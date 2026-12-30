#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parseGrammar, parseRules } from '../src/generator';
import { homepage, name, version } from '../package.json';

const EXTENSIONS = ['.ts', '.mts', '.js', '.mjs'];

const HELP = `Makes a lexer from a grammar: one file with no dependencies.

Usage: npx ${name} <grammar> -o <lexer>

  npx ${name} tokens.grammar -o lexer.ts   TypeScript
  npx ${name} tokens.grammar -o lexer.js   JavaScript

Options:
  -o, --output <file>  where to write the lexer: ${EXTENSIONS.join(', ')}
  -h, --help           show this text
  -v, --version        show the version

The grammar is a text file, one rule per line:

  number := \\d+(\\.\\d+)?
  name := [a-z]\\w*
  space := \\s+

Documentation: ${homepage}`;

const fail = (...lines: string[]): never => {
	console.error(lines.join('\n'));
	process.exit(1);
}

const reason = (e: unknown) => e instanceof Error ? e.message : String(e);

const readArguments = () => {
	try {
		return parseArgs({
			allowPositionals: true,
			options: {
				output: { type: 'string', short: 'o' },
				help: { type: 'boolean', short: 'h' },
				version: { type: 'boolean', short: 'v' }
			}
		});
	} catch (e) {
		return fail(`Error: ${reason(e)}`, '', HELP);
	}
}

const { values, positionals } = readArguments();

if (values.help) {
	console.info(HELP);
	process.exit();
}

if (values.version) {
	console.info(version);
	process.exit();
}

if (positionals.length !== 1) {
	fail(`Error: expected one grammar file, got ${positionals.length || 'none'}`, '', HELP);
}

const input = positionals[0];
const { output } = values;

if (!output) {
	fail('Error: no output file', `Add it: npx ${name} ${input} -o lexer.ts`);
} else {
	const extension = path.extname(output);

	if (!EXTENSIONS.includes(extension)) {
		fail(`Error: cannot tell the language of ${output}`, `Use one of the extensions: ${EXTENSIONS.join(', ')}`);
	}

	if (path.resolve(input) === path.resolve(output)) {
		fail(`Error: ${output} is the grammar itself`, 'Write the lexer to another file');
	}

	let grammar = '';
	try {
		grammar = fs.readFileSync(input, 'utf8').replace(/^\uFEFF/, '');
	} catch (e) {
		fail(`Error: cannot read the grammar: ${reason(e)}`);
	}

	const { rules } = parseRules(grammar);
	const { code, errors } = parseGrammar(grammar, { typescript: extension.endsWith('ts') });

	if (errors.length) {
		fail(
			`Error: ${input} has broken rules, ${output} is not written`,
			...errors.map(error => `  ${error}`),
			`Syntax of the rules: ${homepage.replace('#readme', '')}#grammar`
		);
	}

	if (!rules.length) {
		fail(`Error: ${input} has no rules`, 'Add at least one, for example: number := \\d+');
	}

	try {
		fs.writeFileSync(output, code + '\n');
	} catch (e) {
		fail(`Error: cannot write the lexer: ${reason(e)}`);
	}

	const names = [...new Set(rules.flatMap(rule => rule.slice(0, -1)))];
	const file = path.basename(output);
	const module = file.replace(/ts$/, 'js');
	// tsc, vite and esbuild take the name of the compiled file, node runs the source
	const hint = module === file ? '' : ` // or './${file}' if Node.js runs TypeScript without a build`;

	console.info(`${output} is ready. Token ids: ${[...names, 'FRAG'].map(x => `Lexer.${x}`).join(', ')}

Use it:

  import Lexer from './${module}';${hint}

  const lexer = new Lexer();
  lexer.init('some text');
  for (let token; (token = lexer.nextToken());) {
    console.log(token); // { ids, text, start, line, column }
  }`);
}
