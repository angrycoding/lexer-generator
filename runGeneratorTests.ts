// End-to-end tests: grammar -> generated lexer -> tokens
import fs from 'node:fs';
import path from 'node:path';
import { evaluate, loadSource, require, root } from './loadSource.ts';

const { parseGrammar } = loadSource(path.join(root, 'src/generator'));
const { createAutomaton, describeRanges, walk } = loadSource(path.join(root, 'src/automaton'));

// The generator reads grammars with a lexer made by itself, "yarn updateLexer" makes it anew
const lexerFile = path.join(root, 'src/lexer.ts');
const ownLexer = parseGrammar(fs.readFileSync(path.join(root, 'src/lexer.grammar'), 'utf8'));
if (process.argv.includes('--update')) {
	if (ownLexer.errors.length) throw new Error(ownLexer.errors.join('\n'));
	fs.writeFileSync(lexerFile, ownLexer.code + '\n');
	process.exit();
}

const createLexer = (grammar: string, patch = (code: string) => code) => {
	const { code, errors } = parseGrammar(grammar);
	return { Lexer: evaluate(patch(code), require).default, errors };
}

const tokenize = (Lexer: any, input: string): any[] => {
	const lexer = new Lexer();
	lexer.init(input);
	const result: any[] = [];
	for (let token; (token = lexer.nextToken());) result.push(token);
	return result;
}

// "NAME:text", or "NAME1+NAME2:text" when several rules match
const describe = (Lexer: any, input: string) => {
	const names = Object.fromEntries(Object.entries(Lexer).map(([name, id]) => [id, name]));
	return tokenize(Lexer, input).map(token => (
		token.ids.map((id: number) => names[id] ?? id).sort().join('+') + ':' + token.text
	));
}

let passed = 0;
let failed = 0;

const check = (title: string, actual: any, expected: any) => {
	if (JSON.stringify(actual) === JSON.stringify(expected)) {
		passed++;
	} else {
		failed++;
		console.info('FAILED', JSON.stringify(title), '\n  actual  ', JSON.stringify(actual), '\n  expected', JSON.stringify(expected));
	}
}

check('src/lexer.ts is up to date', fs.readFileSync(lexerFile, 'utf8') === ownLexer.code + '\n', true);
check('src/lexer.grammar errors', ownLexer.errors, []);

const tokenCases: Array<[string, string, string[]]> = [
	// wildcard and negated classes
	['x := .', 'aя\u0000\uffff\n', ['X:a', 'X:я', 'X:\u0000', 'X:\uffff', 'X:\n']],
	['x := [^a]', 'ab', ['FRAG:a', 'X:b']],
	['x := [^a-zb]+', 'ab1cz2', ['FRAG:ab', 'X:1', 'FRAG:cz', 'X:2']],
	['x := "[^"]*"', 'a"b c"d', ['FRAG:a', 'X:"b c"', 'FRAG:d']],
	// alternation
	['x := ab|c', 'abc', ['X:ab', 'X:c']],
	['x := a(b|c)', 'abac', ['X:ab', 'X:ac']],
	['x := (ab|c)+', 'abcab', ['X:abcab']],
	// repetition
	['x := a*', 'aaa', ['X:aaa']],
	['x := (a)*c', 'aac', ['X:aac']],
	['x := (a)*c', 'a', ['FRAG:a']],
	['x := a{2}', 'aaa', ['X:aa', 'FRAG:a']],
	['x := a{2,3}', 'aaaaa', ['X:aaa', 'X:aa']],
	['x := a{2,}', 'aaaaa', ['X:aaaaa']],
	// names
	['a := ab\nb := c', 'abc', ['A:ab', 'B:c']],
	['key := if\nid := [a-z]+', 'if ifx', ['ID+KEY:if', 'FRAG: ', 'ID:ifx']],
	['a,b := x', 'x', ['A+B:x']],
	// longest match, with backtracking to the last accepted position
	['a := x\nb := xyz', 'xyxyz', ['A:x', 'FRAG:y', 'B:xyz']],
	// references
	['f := {n}\\.{n}\nn := {d}+\nd := [0-9]', '12.345', ['F:12.345']],
	['a := x|y\nb := {a}z', 'xzyzx', ['B:xz', 'B:yz', 'A:x']],
	['a := xy\nb := {a}*z', 'xyxyz', ['B:xyxyz']],
	['a := x\nb := \\{a}', '{a}', ['B:{a}']],
	['a := x\nb := [{a}]+', '{a}', ['B:{a}']],
	// character class escapes
	['num := \\d+\nid := \\w+\nws := \\s+', 'a_1 \t\n12', ['ID:a_1', 'WS: \t\n', 'ID+NUM:12']],
	['x := \\s|a', ' a\tb', ['X: ', 'X:a', 'X:\t', 'FRAG:b']],
	['x := \\d{2}\\t', '12\t1t', ['X:12\t', 'FRAG:1t']],
	['x := \\\\d', '\\d1', ['X:\\d', 'FRAG:1']],
	['d := \\d\nx := {d}+\\.{d}+', '10.25', ['X:10.25']],
	// blank lines, spaces, tabs and line endings
	['\n\ta\t:= x\r\n \t \r\n  b , c := y z\r\rd:=w\n', 'xyzw', ['A:x', 'B+C:yz', 'D:w']],
	['a,\tb\t:=\tx', 'x', ['A+B:x']],
	// comments: only whole lines
	['// numbers */ := {nope}\n//\na := \\d+\n\t // x := y\nb := //[^\\n]*', '12// x', ['A:12', 'B:// x']],
	// ":=" inside of an expression
	['x := a:=b', 'a:=b', ['X:a:=b']],
	['num := [0-9.]+', '1.5x', ['NUM:1.5', 'FRAG:x']],
	['word := \\S+', 'a-1 b', ['WORD:a-1', 'FRAG: ', 'WORD:b']],
	// spaces are removed from the grammar, so a space is written as \x20
	['space := [\\x20\\t]+\nnewline := [\\r\\n]+', ' \t\n ', ['SPACE: \t', 'NEWLINE:\n', 'SPACE: ']],
	['x := \\x2', 'x2', ['X:x2']],
	// comment terminator in the grammar
	['x := /\\*[^*]*\\*/', '/* a */b', ['X:/* a */', 'FRAG:b']],
	['num := [0-9]+(\\.[0-9]+)?\nid := [a-z]+\nop := [+*/\\-]', 'p*2/1.5-x', ['ID:p', 'OP:*', 'NUM:2', 'OP:/', 'NUM:1.5', 'OP:-', 'ID:x']],
	// everything that no rule matches up to the next token is one FRAG
	['x := a', 'bcadd', ['FRAG:bc', 'X:a', 'FRAG:dd']],
	['x := abc', 'ababcab', ['FRAG:ab', 'X:abc', 'FRAG:ab']],
	['x := a\ns := \\s', '? ?a', ['FRAG:?', 'S: ', 'FRAG:?', 'X:a']],
	['x := a', '\u{1f600}\u{1f600}a', ['FRAG:\u{1f600}\u{1f600}', 'X:a']],
	// an empty match is not a token
	['x := a*', 'bba', ['FRAG:bb', 'X:a']],
	['x := a', '', []]
];

for (const [grammar, input, expected] of tokenCases) {
	const { Lexer, errors } = createLexer(grammar);
	check(`${grammar} on ${input}`, describe(Lexer, input), expected);
	check(`${grammar} errors`, errors, []);

	// plain JavaScript output: runs as is, without the compiler
	const { code } = parseGrammar(grammar, { typescript: false });
	const JsLexer = new Function(code.replace('export default Lexer;', 'return Lexer;'))();
	check(`${grammar} on ${input} in JavaScript`, describe(JsLexer, input), expected);
}

// single character expressions must accept exactly the same characters as RegExp
const allChars = Array.from({ length: 65536 }, (_, code) => String.fromCharCode(code)).join('');
for (const expression of [
	'\\d', '\\w', '\\s', '\\t', '[\\d]', '[\\w]', '[\\s]', '[\\t]', '[^\\d]', '[^\\w]', '[^\\s]', '[^\\t]',
	'[\\w$-]', '[^\\s\\d,]', '[a-f\\d]', '[\\d-z]', '[a-\\d]', '[^a-\\s]', '[\\t-\\r]', '(\\d|\\s)',
	'.', '[.]', '[^.]', '[+.]', '[+-.]', '[.-9]', '[^\\d.]',
	'\\D', '\\W', '\\S', '[\\D]', '[^\\D]', '[^\\W]', '[^\\S]', '[\\s\\S]', '[\\W\\d]', '[^\\W\\d]', '[a-\\D]',
	'\\x20', '[\\x20\\t]', '[^\\x20]', '[\\x30-\\x39]', '\\xe9', '\\xE9', '\\x5d', '[\\x5d]'
]) {
	const regexp = new RegExp(`^${expression}$`, 's'); // the dot matches line breaks too
	const { Lexer, errors } = createLexer(`x := ${expression}`);
	const wrong = tokenize(Lexer, allChars).flatMap(({ ids: [ id ], text, start }) => {
		// characters that do not match go together, the others one by one
		if (id === Lexer.X && text.length !== 1) return [start];
		return Array.from({ length: text.length }, (_, i) => start + i).filter(code => (id === Lexer.X) !== regexp.test(allChars[code]));
	});
	check(`all characters ${expression}`, wrong.slice(0, 10), []);
	check(`all characters ${expression} errors`, errors, []);
}

// broken rules are reported and do not affect the others
const errorCases: Array<[string, string]> = [
	['bad := (a', 'expected )'],
	['bad :=', 'empty expression'],
	['bad := a{nope}', 'unknown rule {nope}'],
	['bad := a{bad}', 'recursive reference {bad}'],
	['bad := a{3,2,1}', 'unexpected ,'],
	['bad := a[^\\s\\S]', '[^...] matches nothing'],
	['frag := a', 'the name FRAG is reserved'],
	['bad, Frag := a', 'the name FRAG is reserved'],
	['bad := {frag}', 'unknown rule {frag}'],
	// lines that are not rules
	...['bad', 'bad = a', 'bad : = a', ':= a', '1bad := a', 'not-bad := a', 'too bad := a', 'a, := a'].map(
		(line): [string, string] => [line, 'expected "name := expression"']
	)
];

for (const [rule, message] of errorCases) {
	const { Lexer, errors } = createLexer(`${rule}\nid := [a-z]+\nnum := [0-9]+`);
	check(`${rule} error`, errors.map((x: string) => x.endsWith(': ' + message)), [true]);
	check(`${rule} others`, describe(Lexer, 'ab1'), ['ID:ab', 'NUM:1']);
}

check(
	'grammar in the header is as written',
	parseGrammar('\n// one  number\nx   := \\d +  \r\n\n\teq := = // *' + '/\n').code.split('\n\nconst ')[0],
	'/*\n// one  number\nx   := \\d +\n\n\teq := = // *\\/\n*/'
);

{
	// "line:column text" of every token
	const { Lexer } = createLexer('word := [a-z]+\nstring := "[^"]*"\nspace := \\s');
	const positions = (input: string) => {
		const tokens = tokenize(Lexer, input);
		check(`starts in ${input}`, tokens.map(({ start, text }) => input.slice(start, start + text.length)), tokens.map(x => x.text));
		return tokens.map(({ line, column, text }) => `${line}:${column} ${text}`);
	}

	check('token', tokenize(Lexer, 'a\nbc')[2], { ids: [Lexer.WORD], text: 'bc', start: 2, line: 2, column: 1 });
	check('FRAG token', tokenize(Lexer, 'a?')[1], { ids: [Lexer.FRAG], text: '?', start: 1, line: 1, column: 2 });
	check('positions', positions('ab c'), ['1:1 ab', '1:3  ', '1:4 c']);
	check('positions of FRAG', positions('a??\n?'), ['1:1 a', '1:2 ??', '1:4 \n', '2:1 ?']);
	check('positions in an empty text', positions(''), []);
	check('positions after \\n', positions('a\n\nb'), ['1:1 a', '1:2 \n', '2:1 \n', '3:1 b']);
	// \r\n is one line break, also between two tokens
	check('positions after \\r\\n', positions('a\r\nb'), ['1:1 a', '1:2 \r', '1:3 \n', '2:1 b']);
	check('positions after \\r', positions('a\rb'), ['1:1 a', '1:2 \r', '2:1 b']);
	check('positions after a multiline token', positions('"a\n\nb"c'), ['1:1 "a\n\nb"', '3:3 c']);

	// position of the next token, then of the end
	const nextPositions = (input: string) => {
		const lexer = new Lexer();
		lexer.init(input);
		const result: string[] = [];
		do {
			const { start, line, column } = lexer.getPosition();
			result.push(`${start} ${line}:${column}`);
		} while (lexer.nextToken());
		return result;
	}

	check('position of the end', nextPositions('ab c'), ['0 1:1', '2 1:3', '3 1:4', '4 1:5']);
	check('position of the end after a line break', nextPositions('a\n'), ['0 1:1', '1 1:2', '2 2:1']);
	check('position of the end after FRAG', nextPositions('?'), ['0 1:1', '1 1:2']);
	check('position of the end of an empty text', nextPositions(''), ['0 1:1']);

	// line breaks inside of FRAG
	const { Lexer: OnlyA } = createLexer('a := a');
	check('positions after a multiline FRAG', tokenize(OnlyA, '?\n\r\n?a\r\na').map(({ line, column, text }) => `${line}:${column} ${text}`), [
		'1:1 ?\n\r\n?', '3:2 a', '3:3 \r\n', '4:1 a'
	]);

	// ignored tokens
	const ignoring = (input: string, ...ignored: number[]) => {
		const lexer = new Lexer();
		lexer.init(input, ...ignored);
		const result: string[] = [];
		for (let token; (token = lexer.nextToken());) result.push(`${token.line}:${token.column} ${token.text}`);
		const { line, column } = lexer.getPosition();
		return [...result, `${line}:${column} end`];
	}
	check('ignored spaces', ignoring(' a\n  b? ', Lexer.SPACE), ['1:2 a', '2:3 b', '2:4 ?', '2:6 end']);
	check('several ignored ids', ignoring('a "b" ??c', Lexer.SPACE, Lexer.STRING, Lexer.FRAG), ['1:1 a', '1:9 c', '1:10 end']);
	check('only ignored tokens', ignoring(' \n ', Lexer.SPACE), ['2:2 end']);
	{
		const { Lexer } = createLexer('key := if\nid := [a-z]+\nspace := \\s');
		const lexer = new Lexer();
		lexer.init('if b', Lexer.KEY, Lexer.SPACE);
		check('one of the ids is ignored', lexer.nextToken().text, 'b');
		lexer.init('if b');
		check('init without ignored ids', lexer.nextToken().text, 'if');
	}

	// the lexer reads "a\n\n" looking for the "1" and goes back
	const { Lexer: Backtracking } = createLexer('long := a\\n\\n1\nword := a\nspace := \\s');
	check('positions after going back', tokenize(Backtracking, 'a\n\na\n\n1a').map(({ line, column, text }) => `${line}:${column} ${text}`), [
		'1:1 a', '1:2 \n', '2:1 \n', '3:1 a\n\n1', '5:2 a'
	]);

	// compared with a simple count from the beginning of the text
	const pieces = ['a', '\n', '\r', '\r\n', '"', '?', ' ', '1', 'a\n\n'];
	let wrong = 0;
	for (let i = 0; i < 2000; i++) {
		const input = Array.from({ length: i % 12 }, (_, j) => pieces[(i * 31 + j * j * 7 + (i >> j)) % pieces.length]).join('');
		for (const AnyLexer of [Lexer, Backtracking]) for (const { start, line, column } of tokenize(AnyLexer, input)) {
			const before = input.slice(0, start);
			// \r\n cut in half is not a line break yet
			const lines = (input[start - 1] === '\r' && input[start] === '\n' ? before.slice(0, -1) + ' ' : before).split(/\r\n|\r|\n/);
			if (line !== lines.length || column !== lines[lines.length - 1].length + 1) wrong++;
		}
	}
	check('positions in different texts', wrong, 0);

	const lexer = new Lexer();
	lexer.init('a\nb\nc');
	while (lexer.nextToken());
	lexer.init('d');
	check('positions after init', lexer.nextToken(), { ids: [Lexer.WORD], text: 'd', start: 0, line: 1, column: 1 });
}

check('error positions', createLexer('a := x\r\n\r\n  b = y\n  c, e := ( \nd\n// f\nf := {g} +').errors, [
	'line 3: b = y: expected "name := expression"',
	'line 4: c, e := (: expected an expression',
	'line 5: d: expected "name := expression"',
	'line 7: f := {g} +: unknown rule {g}'
]);

// automata for the demo page
const automatonCases: Array<[string, string, number, string[]]> = [
	['x := \\d+(\\.\\d+)?', 'X', 4, ['0 \\d 1', '1 \\d 1', '1 . 2', '2 \\d 3', '3 \\d 3']],
	['x := {y}\ny := a|b', 'X', 2, ['0 ab 1']],
	['x := a\nx := bc', 'X', 3, ['0 a 1', '0 b 2', '2 c 1']],
	['x := "[^"]*"', 'X', 3, ['0 " 1', '1 not " 1', '1 " 2']],
	['x := (a|b)*abb', 'X', 4, ['0 a 1', '0 b 0', '1 a 1', '1 b 2', '2 a 1', '2 b 3', '3 a 1', '3 b 0']]
];

for (const [grammar, name, count, edges] of automatonCases) {
	const { automaton } = createAutomaton(grammar, name);
	check(`automaton states ${grammar}`, automaton.accepting.length, count);
	check(`automaton edges ${grammar}`, automaton.edges.map(({ from, to, ranges }: any) => (
		`${from} ${describeRanges(ranges)} ${to}`
	)).sort(), [...edges].sort());
}

check('automaton of a broken rule', createAutomaton('x := (a', 'X').error, 'expected )');
check('automaton with too many states', createAutomaton('x := (a|b)*a(a|b){12}', 'X').error, 'more than 200 states');
check('labels', [
	[[0, 65535]], [[97, 122]], [[32, 32], [9, 10]], [[48, 57], [65, 90], [95, 95], [97, 122]], [[0, 47], [58, 65535]], [[0, 9], [11, 65535]], [[0xd800, 0xdfff]]
].map(describeRanges), ['any', 'a–z', '\\t\\n ␣', '\\w', '\\D', 'not \\n', '\\ud800–\\udfff']);

{
	const { automaton } = createAutomaton('x := \\d+(\\.\\d+)?', 'X');
	check('walk', walk(automaton, '12.x'), { path: [0, 1, 1, 2], matched: 2 });
	check('walk without a match', walk(automaton, 'x'), { path: [0], matched: 0 });
}

// random expressions must accept exactly the same strings as RegExp
let seed = 1;
const random = (max: number) => {
	seed = (seed * 1103515245 + 12345) % 2147483648;
	return Math.floor(seed / 65536) % max;
}

const randomExpression = (depth: number): string => {
	const kind = depth <= 0 ? 0 : random(6);
	if (kind <= 1) return ['a', 'b', 'c', '[ab]', '[^b]', '.'][random(6)];
	if (kind === 2) return randomExpression(depth - 1) + randomExpression(depth - 1);
	if (kind === 3) return `(${randomExpression(depth - 1)}|${randomExpression(depth - 1)})`;
	return `(${randomExpression(depth - 1)})` + ['*', '+', '?', '{2}', '{1,2}', '{2,}'][random(6)];
}

const words = ['a', 'b', 'c'];
for (let i = 0; words[i].length < 4; i++) words.push(...['a', 'b', 'c'].map(x => words[i] + x));

for (let i = 0; i < 300; i++) {
	const expression = randomExpression(4);
	const regexp = new RegExp(`^(?:${expression})$`);
	// a tiny limit makes every other lexer drop its state cache all the time
	const { Lexer } = createLexer(`x := ${expression}`, code => (
		i % 2 ? code.replace(/MAX_STATES = \d+/, 'MAX_STATES = 3') : code
	));
	const wrong = words.filter(word => {
		const { ids: [ id ], text } = tokenize(Lexer, word)[0];
		return (id === Lexer.X && text === word) !== regexp.test(word);
	});
	check(`random ${expression}`, wrong, []);

	// the drawn automaton must find the same token as the lexer
	const { automaton } = createAutomaton(`x := ${expression}`, 'X');
	const different = words.filter(word => {
		const { ids: [ id ], text } = tokenize(Lexer, word)[0];
		return walk(automaton, word).matched !== (id === Lexer.X ? text.length : 0);
	});
	check(`automaton ${expression}`, different, []);
}

console.info(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
