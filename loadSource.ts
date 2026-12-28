// Loads the sources in node: used by the tests and by the benchmark
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const require = createRequire(import.meta.url);
export const root = path.dirname(fileURLToPath(import.meta.url));

// The sources use extensionless imports, which node cannot resolve, so they are compiled here
export const evaluate = (code: string, requireFn: (id: string) => any): any => {
	const { outputText } = ts.transpileModule(code, {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }
	});
	const module = { exports: {} as any };
	new Function('module', 'exports', 'require', outputText)(module, module.exports, requireFn);
	return module.exports;
}

export const loadSource = (file: string): any => {
	const found = [file + '.ts', path.join(file, 'index.ts')].find(x => fs.existsSync(x));
	if (!found) throw new Error(`cannot find ${file}`);
	return evaluate(fs.readFileSync(found, 'utf8'), id => (
		id.startsWith('.') ? loadSource(path.resolve(path.dirname(found), id)) : require(id)
	));
}
