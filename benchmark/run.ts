// Compares generated lexers with moo and chevrotain on the same texts.
// Every lexer runs in its own process, so that they do not affect each other.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import moo from 'moo';
import { createToken, Lexer as ChevrotainLexer } from 'chevrotain';
import { loadSource, root } from '../loadSource.ts';

const TEXT_LENGTH = 1_000_000;
const WARMUP_MS = 1000;
const MEASURE_MS = 3000;

type Tokenize = (text: string) => any[];
type Task = { text: string, lexers: { [name: string]: () => [Tokenize, (token: any) => string] } };

const repeat = (create: (index: number) => string, separator: string) => {
	const parts: string[] = [];
	for (let length = 0, i = 0; length < TEXT_LENGTH; i++) {
		parts.push(create(i));
		length += parts[i].length + separator.length;
	}
	return parts.join(separator);
}

const generated = (grammar: string): [Tokenize, (token: any) => string] => {
	const { parseGrammar } = loadSource(root + '/src/generator');
	const { code, errors } = parseGrammar(grammar, { typescript: false });
	if (errors.length) throw new Error(errors.join('\n'));
	const lexer = new (new Function(code.replace('export default Lexer;', 'return Lexer;'))())();
	return [text => {
		const result: any[] = [];
		lexer.init(text);
		for (let token; (token = lexer.nextToken());) result.push(token);
		return result;
	}, token => token[token.length - 1]];
}

const withMoo = (rules: any): [Tokenize, (token: any) => string] => {
	const lexer = moo.compile(rules);
	return [text => {
		const result: any[] = [];
		lexer.reset(text);
		for (let token; (token = lexer.next());) result.push(token);
		return result;
	}, token => token.text];
}

const withChevrotain = (tokens: any[]): [Tokenize, (token: any) => string] => {
	const lexer = new ChevrotainLexer(tokens, { positionTracking: 'onlyOffset', ensureOptimizations: true });
	return [text => {
		const { tokens, errors } = lexer.tokenize(text);
		if (errors.length) throw new Error(errors[0].message);
		return tokens;
	}, token => token.image];
}

const KEYWORDS = ['if', 'else', 'while', 'return', 'let'];

const tasks: { [name: string]: Task } = {
	JSON: {
		text: '[' + repeat(i => JSON.stringify({
			id: i, name: `User "${i}"`, balance: i * -1.25, active: i % 2 === 0, tags: ['one', 'two', null]
		}, null, i % 2 ? 2 : 0), ',\n') + ']',
		lexers: {
			'lexer-generator': () => generated(String.raw`
				string := "([^"\\]|\\.)*"
				number := -?\d+(\.\d+)?([eE][+\-]?\d+)?
				literal := true|false|null
				punctuation := [{}\[\],:]
				space := \s+
			`),
			moo: () => withMoo({
				space: { match: /\s+/, lineBreaks: true },
				string: /"(?:[^"\\]|\\.)*"/,
				number: /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/,
				literal: ['true', 'false', 'null'],
				punctuation: ['{', '}', '[', ']', ',', ':']
			}),
			chevrotain: () => withChevrotain([
				createToken({ name: 'space', pattern: /\s+/ }),
				createToken({ name: 'string', pattern: /"(?:[^"\\]|\\.)*"/ }),
				createToken({ name: 'number', pattern: /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/ }),
				createToken({ name: 'literal', pattern: /true|false|null/ }),
				createToken({ name: 'punctuation', pattern: /[{}[\],:]/ })
			])
		}
	},
	'Program code': {
		text: repeat(i => `// step ${i}
let count${i} = ${i}.5;
while (count${i} <= limit) {
  if (count${i} == ${i * 3}) return 'done ${i}';
  else count${i} = count${i} + step * 2;
}`, '\n'),
		lexers: {
			'lexer-generator': () => generated(String.raw`
				keyword := if|else|while|return|let
				id := [a-zA-Z_$][\w$]*
				number := \d+(\.\d+)?
				string := '[^'\n]*'
				comment := //[^\n]*
				operator := [+*/%<>=!\-]|==|!=|<=|>=
				bracket := [(){};,]
				space := \s+
			`),
			moo: () => withMoo({
				space: { match: /\s+/, lineBreaks: true },
				id: { match: /[a-zA-Z_$][\w$]*/, type: moo.keywords({ keyword: KEYWORDS }) },
				number: /\d+(?:\.\d+)?/,
				string: /'[^'\n]*'/,
				comment: /\/\/[^\n]*/,
				operator: /==|!=|<=|>=|[+*/%<>=!-]/,
				bracket: /[(){};,]/
			}),
			chevrotain: () => {
				const id = createToken({ name: 'id', pattern: /[a-zA-Z_$][\w$]*/ });
				return withChevrotain([
					createToken({ name: 'space', pattern: /\s+/ }),
					createToken({ name: 'keyword', pattern: /if|else|while|return|let/, longer_alt: id }),
					id,
					createToken({ name: 'number', pattern: /\d+(?:\.\d+)?/ }),
					createToken({ name: 'string', pattern: /'[^'\n]*'/ }),
					createToken({ name: 'comment', pattern: /\/\/[^\n]*/ }),
					createToken({ name: 'operator', pattern: /==|!=|<=|>=|[+*/%<>=!-]/ }),
					createToken({ name: 'bracket', pattern: /[(){};,]/ })
				]);
			}
		}
	}
};

const measure = (taskName: string, lexerName: string) => {
	const { text, lexers } = tasks[taskName];
	const [ tokenize, getText ] = lexers[lexerName]();

	const tokens = tokenize(text).map(getText);
	if (tokens.join('') !== text) throw new Error(`${lexerName} lost a part of the text`);

	const run = (duration: number) => {
		const times: number[] = [];
		for (const end = performance.now() + duration; performance.now() < end;) {
			const start = performance.now();
			tokenize(text);
			times.push(performance.now() - start);
		}
		return times.sort((a, b) => a - b);
	}

	run(WARMUP_MS);
	const times = run(MEASURE_MS);
	return {
		speed: text.length / 1000 / times[times.length >> 1],
		count: tokens.length,
		// lexers must split the text in the same way, otherwise there is nothing to compare
		hash: createHash('sha256').update(JSON.stringify(tokens)).digest('hex')
	};
}

const [ , , taskName, lexerName ] = process.argv;

if (taskName) {
	console.info(JSON.stringify(measure(taskName, lexerName)));
} else {
	console.info(`Node.js ${process.version}, millions of characters per second, more is better\n`);
	for (const [ name, { lexers } ] of Object.entries(tasks)) {
		const results = Object.keys(lexers).map(lexer => {
			const { stdout, stderr, status } = spawnSync(process.execPath, ['--no-warnings', fileURLToPath(import.meta.url), name, lexer], { encoding: 'utf8' });
			if (status) throw new Error(stderr);
			return { lexer, ...JSON.parse(stdout) };
		});
		if (new Set(results.map(x => x.hash)).size !== 1) throw new Error(`${name}: lexers return different tokens`);
		console.info(`${name}, ${results[0].count} tokens`);
		for (const { lexer, speed } of results) console.info(`  ${lexer.padEnd(16)} ${speed.toFixed(1)}`);
	}
}
