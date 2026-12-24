import parseRegExp from "./re2ast";
import AST2NFA from "./ast2nfa";
import { useState } from "react";
import Lexer from './lexer';
import x from 'js-beautify'


import XLexer from './xlexer';


const xLexer = new XLexer();


xLexer.init(`
	
	.52e+3
	
`)
console.info(xLexer.nextToken())
console.info(xLexer.nextToken())
console.info(xLexer.nextToken())
console.info(xLexer.nextToken())
console.info(xLexer.nextToken())
console.info(xLexer.nextToken())
console.info(xLexer.nextToken())




type TransitionTable = {
	table: number[],
	// token name -> id used for it in the table
	ids: {[name: string]: number},
	errors: string[]
};

// Replaces {name} with the expression of that rule, following nested references.
// Escaped characters and [...] classes are matched first so that they stay untouched.
const expandReferences = (expression: string, rules: Map<string, string>, path: string[]): string => {
	return expression.replace(/\\[^]|\[(?:\\[^]|[^\]\\])*\]|\{([^}]+)\}/g, (value: string, match?: string) => {
		// not a reference, or a quantifier such as {2,3}
		if (!match || !/^[a-z$_][a-z$_0-9]*$/i.test(match)) return value;
		const name = match.toUpperCase();
		const regexp = rules.get(name);
		if (regexp === undefined) throw(`unknown rule {${match}}`);
		if (!regexp) throw(`rule {${match}} is empty`);
		if (path.includes(name)) throw(`recursive reference {${match}}`);
		return `(${expandReferences(regexp, rules, [...path, name])})`;
	});
}

const createTransitionTable = (...tokens: Array<[string, string, ...string[]]>): TransitionTable => {

	const errors: string[] = [];

	const nfa: {[key: string]: any[]} = {};

	AST2NFA.reset();

	const rules = new Map<string, string>();
	for (const token of tokens) {
		for (const name of token.slice(0, -1)) {
			if (!rules.has(name)) rules.set(name, token[token.length - 1]);
		}
	}

	for (const token of tokens) {
		const [ expression, ...names ] = token.reverse();
		try {
			if (!expression) throw("empty expression");
			const ast = parseRegExp(expandReferences(expression, rules, names))
			AST2NFA(ast, 0, names.join(','), nfa);
		} catch (e) {
			errors.push(`${names.join(',')} := ${expression}: ${e instanceof Error ? e.message : e}`);
		}
	}


	for (const state in nfa) {
		nfa[state].push(0);
	}




	{

		const x: any = {};

		for (const stateId in nfa) {
			// nothing can point to the start state: its offset is 0, which is the terminator
			if (stateId === '0') continue;
			const stateStr = JSON.stringify(nfa[stateId]);
	
			if (!x[stateStr]) {
				x[stateStr] = [stateId];
			} else {
				x[stateStr].push(stateId);
			}
		}
	
	
	
		const mappings: any = {};

		for (const stateStr in x) {
			const redirectToState = x[stateStr][0];
			for (const removeState of x[stateStr].slice(1)) {
				delete nfa[removeState];
				mappings[removeState] = redirectToState;
			}
		}

		for (const key in nfa) {
			for (const [index, item] of Array.from(nfa[key].entries())) {
				if (item instanceof Array) {
					const lastItem = item[item.length - 1];
					if (mappings[lastItem]) {
						item[item.length - 1] = mappings[lastItem];
					}
				} else if (mappings[item]) {
					nfa[key][index] = mappings[item];
				}

			}
		}
	}




	
	console.info(JSON.stringify(nfa, null, '\t'))



	
	let counter = 0;
	let mappings: any = {};
	for (const key in nfa) {
		mappings[key] = counter;
		counter -= nfa[key].flat(Infinity).length
	}



	let result: any = [];


	for (const key in nfa) {
		result.push(...nfa[key].map((item: any) => {
			
			if (item instanceof Array) {
				const lastItem = item[item.length - 1];
				if (mappings[lastItem]) {
					item[item.length - 1] = mappings[lastItem];
				}
				// 0 terminates a state in the table, so char codes are stored shifted by 1
				for (let i = 0; i < item.length - 1; i++) item[i]++;
			} else if (mappings[item]) {
				item = mappings[item];
			}


			return item;
		}));
	}


	result = result.flat(Infinity)

	const length = result.length;
	const idMappigns: any = {};

	let foo = 0;
	for (let c = 0; c < length; c++) {
		const terminal = result[c];
		if (typeof terminal !== 'string') continue;
		result[c] = idMappigns[terminal] = idMappigns[terminal] || -(length + foo++);
	}


	return { table: result, ids: idMappigns, errors };
}

const closure = (transitionTable: number[], input: number[]) => {
	for (const offset of input) {
		for (let c = Math.abs(offset); c < transitionTable.length; c++) {
			const shift = transitionTable[c];
			if (shift >= 0) break;
			if (!input.includes(shift)) {
				input.push(shift);
			}
		}
	}
	return input;
}
const lexer = new Lexer()


const parseContents = () => {
	let result = '';
	for (;;) {
		const token = lexer.nextToken();
		if (!token) break
		if (token.includes(Lexer.NEWLINE)) break;
		result += token[1];
	}
	return result;
}

const parseGrammar = (grammar: string): { code: string, errors: string[] } => {

	grammar = grammar.replace(/[ ]+/g, '');

	const result: Array<[string, string, ...string[]]> = [];
	lexer.init(grammar);


	for (;;) {
		let name: any = lexer.nextToken();
		if (!name) break;
		if (name.includes(Lexer.ID)) {
			name = name.pop().split(':').shift().split(',').map((x: any) => x.trim().toUpperCase()).join(',') as string;
			const contents = parseContents();
			// @ts-ignore
			result.push([...name.split(','), contents]);
		}
	}

	const { table, ids, errors } = createTransitionTable(...result);

	const names = Array.from(new Set(result.flatMap((token: any) => token.slice(1) as string[])));

	const code = x(`

/*
${grammar.trim().replace(/[ \t]+/g, '').replace(/\*\//g, '*\\/') /* keep the comment open; "\/" means the same as "/" in a grammar */}
*/

		const transitionTable = new Int32Array(${JSON.stringify(table, null, '\t')});
		const transitionTableLength = ${table.length};
		const startSet = ${JSON.stringify(closure(table, [0]))};
	
		const closure = (input: number[]) => {
			for (const offset of input) {
				for (let c = Math.abs(offset); c < transitionTableLength; c++) {
					const shift = transitionTable[c];
					if (shift >= 0) break;
					if (!input.includes(shift)) {
						input.push(shift);
					}
				}
			}
		}

		const goto = (input: number[], code: number) => {
			const output: number[] = [];
			for (const offset of input) {
				for (let c = Math.abs(offset); c < transitionTableLength; c++) {

					const first = transitionTable[c];
					if (first === 0) break;
					if (first < 0) continue;
					const second = transitionTable[c + 1];

					if (second > 0) {

						if (code >= first && code <= second) {
							const third = transitionTable[c + 2];
							if (!output.includes(third)) {
								output.push(third);
							}
						}

						c += 2;
					}

					else if (second < 0) {

						if (code === first) {
							if (!output.includes(second)) {
								output.push(second);
							}
						}

						c += 1;
					}

				}
			}

			if (output.length) closure(output);
			return output;

		}

		// Characters that no rule tells apart share a class, so that states need one transition per class
		const classOf = new Uint16Array(65537);
		const classSample: number[] = [];

		{
			const isBoundary = new Uint8Array(65538);
			isBoundary[1] = 1;
			for (let c = 0; c < transitionTableLength; c++) {
				const first = transitionTable[c];
				if (first <= 0) continue;
				const isRange = transitionTable[c + 1] > 0;
				isBoundary[first] = 1;
				isBoundary[(isRange ? transitionTable[c + 1] : first) + 1] = 1;
				c += isRange ? 2 : 1;
			}
			for (let code = 1; code < classOf.length; code++) {
				if (isBoundary[code]) classSample.push(code);
				classOf[code] = classSample.length - 1;
			}
		}

		// Sets of table offsets are turned into states on first use and then reused.
		// next: undefined - not computed yet, null - no transition
		type State = { set: number[], tokens: number[], next: Array<State | null | undefined> };

		const MAX_STATES = 2000;
		const states = new Map<string, State>();

		const createState = (set: number[]): State => {
			const key = set.join();
			let state = states.get(key);
			if (!state) {
				state = {
					set,
					tokens: set.filter(a => Math.abs(a) >= transitionTableLength),
					next: new Array(classSample.length).fill(undefined)
				};
				states.set(key, state);
			}
			return state;
		}

		let startState = createState(startSet);

		const computeNext = (state: State, charClass: number): State | null => {
			// some grammars have exponentially many states, start over instead of eating all the memory
			if (states.size >= MAX_STATES) {
				states.clear();
				startState = createState(startSet);
			}
			const set = goto(state.set, classSample[charClass]);
			return state.next[charClass] = set.length ? createState(set) : null;
		}

		class Lexer {
			private offset = 0;
			private inputLen = 0;
			private inputStr = '';

			static FRAG = -1;

			${names.filter(name => name in ids).map(name => `static ${name} = ${ids[name]};`).join('\n')}

			init = (input: string) => {
				this.offset = 0;
				this.inputStr = input;
				this.inputLen = input.length;
			}

			nextToken = () => {

				const { inputLen, inputStr, offset } = this;

				if (offset >= inputLen) return;

				let state = startState;
				let tokens: number[] | undefined;
				let end = offset;

				for (let c = offset; c < inputLen; c++) {
					const charClass = classOf[inputStr.charCodeAt(c) + 1]; // codes in the table are shifted by 1
					let next = state.next[charClass];
					if (next === undefined) next = computeNext(state, charClass);
					if (next === null) break;
					state = next;
					if (state.tokens.length) {
						tokens = state.tokens;
						end = c + 1;
					}
				}

				if (!tokens) {
					this.offset++;
					return [Lexer.FRAG, inputStr[offset]];
				}

				this.offset = end;
				const text = inputStr.slice(offset, end);
				// spreading is slow, and most tokens have just one name
				return tokens.length === 1 ? [tokens[0], text] : [...tokens, text];

			}

		}


		export default Lexer;

	
	`);

	return { code, errors };
}

// parseGrammar(`
// 	space := \\s
// 	id := [a-zA-Z$_][a-zA-Z$_0-9]*
// 	ID:={space}*{id}({space}*,{space}*{id})*{space}*:={space}*
// `)

const App = () => {

	const [ grammar, setGrammar ] = useState('');
	const { code, errors } = parseGrammar(grammar);

	return <div style={{border: '1px solid red', position: 'fixed', inset: 0, display: 'flex'}}>
		<textarea style={{flex: 1}} value={grammar} onChange={e => setGrammar(e.target.value)}></textarea>
		<div style={{flex: 1, display: 'flex', flexDirection: 'column'}}>
			{errors.length > 0 && <pre style={{margin: 0, padding: 8, color: 'red', whiteSpace: 'pre-wrap'}}>{errors.join('\n')}</pre>}
			<textarea readOnly style={{flex: 1, whiteSpace: 'pre', overflow: 'auto'}} value={code} />
		</div>
	</div>;
}

export default App;
