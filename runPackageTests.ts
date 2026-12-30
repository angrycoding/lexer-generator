// Packs the npm package, installs it into an empty folder and does there what the docs say
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = import.meta.dirname;
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-lexer-generator-'));
const file = (name: string) => path.join(folder, name);
const write = (name: string, contents: string) => fs.writeFileSync(file(name), contents);

// contents of the ``` blocks of a section
const readBlocks = (document: string, heading: string) => {
	const text = fs.readFileSync(path.join(root, document), 'utf8');
	const section = text.split(/^## /m).find(x => x.startsWith(heading + '\n'));
	assert(section, `${document} has no section "${heading}"`);
	return [...section.matchAll(/^( *)```\w*\n([^]*?)^ *```$/gm)].map(([, indent, code]) => (
		code.replace(new RegExp(`^${indent}`, 'gm'), '')
	));
}

const run = (command: string) => {
	const { status, stdout, stderr } = spawnSync(command, { cwd: folder, encoding: 'utf8', shell: true });
	return { status, stdout, stderr };
}

const succeed = (command: string) => {
	const { status, stdout, stderr } = run(command);
	assert.equal(status, 0, `${command}\n${stdout}${stderr}`);
	return stdout;
}

const fails = (command: string, ...messages: string[]) => {
	const { status, stderr } = run(command);
	assert.equal(status, 1, command);
	for (const message of messages) assert(stderr.includes(message), `${command}: no "${message}" in\n${stderr}`);
}

try {
	execFileSync('npm', ['pack', '--silent', '--pack-destination', folder], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
	const archive = fs.readdirSync(folder).find(x => x.endsWith('.tgz'));
	succeed(`npm install --no-audit --no-fund ./${archive}`);

	// the package has no dependencies
	assert.deepEqual(fs.readdirSync(file('node_modules')).filter(x => !x.startsWith('.')), ['ts-lexer-generator']);

	// README, quick start
	const [grammar, command, example, expected] = readBlocks('README.md', 'Quick start');
	write('tokens.grammar', grammar);
	succeed(command);
	write('example.mjs', example);
	assert.equal(succeed('node example.mjs'), expected);

	// README, use from code
	const [fromCode] = readBlocks('README.md', 'Use from code');
	write('code.mjs', `${fromCode}\nconsole.log(errors.length, code.includes('static NUMBER'));`);
	assert.equal(succeed('node code.mjs'), '0 true\n');

	// SKILL.md, together with the types of the package
	const [skillGrammar, skillCommand, skillExample] = readBlocks('skills/ts-lexer-generator/SKILL.md', 'Minimal example');
	write('tokens.grammar', skillGrammar);
	succeed(skillCommand);
	write('skill.ts', skillExample);
	write('types.ts', `import { parseGrammar } from 'ts-lexer-generator';\nexport const code: string = parseGrammar('a := b').code;`);
	write('package.json', JSON.stringify({ ...JSON.parse(fs.readFileSync(file('package.json'), 'utf8')), type: 'module' }));
	const tsc = `node "${path.join(root, 'node_modules/typescript/bin/tsc')}" --strict --noImplicitReturns --noUnusedLocals --target es2022 --lib es2022,dom`;
	succeed(`${tsc} --noEmit --module nodenext types.ts`);
	succeed(`${tsc} --module esnext --moduleResolution bundler --outDir out skill.ts`);
	write('out/run.mjs', fs.readFileSync(file('out/skill.js'), 'utf8').replace("'./lexer'", "'./lexer.js'"));
	assert.equal(succeed('node out/run.mjs'), 'keyword if\nid x1\nother "a b"\n');

	// the import that the command advises for node without a build
	const advice = succeed('npx ts-lexer-generator tokens.grammar -o direct.ts');
	assert(advice.includes("'./direct.js'"));
	const [, source] = advice.match(/or '(\.\/direct\.ts)'/) ?? [];
	assert(source, advice);
	write('direct-run.ts', `import Lexer, { type Token } from '${source}';
const lexer = new Lexer();
lexer.init('if');
const token: Token | undefined = lexer.nextToken();
console.log(token?.text, lexer.getPosition().column);`);
	assert.equal(succeed('node --no-warnings direct-run.ts'), 'if 3\n');
	succeed(`${tsc} --noEmit --allowImportingTsExtensions --module nodenext direct-run.ts`);
	assert(!succeed('npx ts-lexer-generator tokens.grammar -o direct.js').includes(' or '));

	// mistakes come with a reason, and nothing is written
	const cli = 'npx ts-lexer-generator';
	write('broken.grammar', 'a := (b\nid = x\n');
	write('empty.grammar', '// nothing\n');
	fails(`${cli} broken.grammar -o broken.ts`, 'line 1: a := (b: expected )', 'line 2: id = x: expected "name := expression"', 'angrycoding/lexer-generator#grammar');
	fails(`${cli} empty.grammar -o broken.ts`, 'has no rules');
	fails(`${cli} missing.grammar -o broken.ts`, 'cannot read the grammar');
	fails(`${cli} tokens.grammar -o broken.txt`, '.ts, .mts, .js, .mjs');
	fails(`${cli} tokens.grammar`, '-o lexer.ts');
	fails(`${cli} tokens.grammar -o no/such/folder.ts`, 'cannot write the lexer');
	fails(cli, 'expected one grammar file', 'Usage:');
	fails(`${cli} --nope`, '--nope', 'Usage:');
	assert(!fs.existsSync(file('broken.ts')));

	// files with a byte order mark, as some Windows editors save them
	write('bom.grammar', '\uFEFFa := b');
	succeed(`${cli} bom.grammar -o bom.js`);

	console.info('package tests passed');
} finally {
	fs.rmSync(folder, { recursive: true, force: true });
}
