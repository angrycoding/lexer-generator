// End-to-end tests: grammar -> generated lexer -> tokens
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const root = path.dirname(fileURLToPath(import.meta.url));

// The sources use extensionless imports, which node cannot resolve, so they are compiled here
const evaluate = (code: string, requireFn: (id: string) => any): any => {
	const { outputText } = ts.transpileModule(code, {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }
	});
	const module = { exports: {} as any };
	new Function('module', 'exports', 'require', outputText)(module, module.exports, requireFn);
	return module.exports;
}

const loadSource = (file: string): any => {
	const found = [file + '.ts', path.join(file, 'index.ts')].find(x => fs.existsSync(x));
	if (!found) throw new Error(`cannot find ${file}`);
	return evaluate(fs.readFileSync(found, 'utf8'), id => (
		id.startsWith('.') ? loadSource(path.resolve(path.dirname(found), id)) : require(id)
	));
}

const { parseGrammar } = loadSource(path.join(root, 'src/generator'));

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
		token.slice(0, -1).map((id: number) => names[id] ?? id).sort().join('+') + ':' + token[token.length - 1]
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
	['x := [^a-zb]+', 'ab1cz2', ['FRAG:a', 'FRAG:b', 'X:1', 'FRAG:c', 'FRAG:z', 'X:2']],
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
	['x := \\d{2}\\t', '12\t1t', ['X:12\t', 'FRAG:1', 'FRAG:t']],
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
	const wrong = tokenize(Lexer, allChars).flatMap(([ id, text ], code) => (
		text === allChars[code] && (id === Lexer.X) === regexp.test(text) ? [] : [code]
	));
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
	'comments in the header',
	parseGrammar('// one  number\nx := \\d +').code.includes('/*\n// one  number\nx:=\\d+\n*/'),
	true
);

check('error positions', createLexer('a := x\r\n\r\n  b = y\nc := (\nd').errors, [
	'line 3: b = y: expected "name := expression"',
	'line 5: d: expected "name := expression"',
	'C := (: expression'
]);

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
		const [ id, text ] = tokenize(Lexer, word)[0];
		return (id === Lexer.X && text === word) !== regexp.test(word);
	});
	check(`random ${expression}`, wrong, []);
}

console.info(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
