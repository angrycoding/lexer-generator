import parseRegExp from "./re2ast";
import AST2NFA from "./ast2nfa";
import Lexer from './lexer';

type TransitionTable = {
	table: number[],
	// token name -> id used for it in the table
	ids: {[name: string]: number},
	// broken tokens: index in the arguments and the reason
	errors: Array<{ index: number, message: string }>
};

// Replaces {name} with the expression of that rule, following nested references.
// Escaped characters and [...] classes are matched first so that they stay untouched.
export const expandReferences = (expression: string, rules: Map<string, string>, path: string[]): string => {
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

export const createTransitionTable = (...tokens: Array<[string, string, ...string[]]>): TransitionTable => {

	const errors: TransitionTable['errors'] = [];

	const nfa: {[key: string]: any[]} = {};

	AST2NFA.reset();

	const rules = new Map<string, string>();
	for (const token of tokens) {
		for (const name of token.slice(0, -1)) {
			if (!rules.has(name)) rules.set(name, token[token.length - 1]);
		}
	}

	for (const [ index, token ] of tokens.entries()) {
		const [ expression, ...names ] = token.reverse();
		try {
			if (!expression) throw("empty expression");
			const ast = parseRegExp(expandReferences(expression, rules, names))
			AST2NFA(ast, 0, names.join(','), nfa);
		} catch (e) {
			errors.push({ index, message: e instanceof Error ? e.message : String(e) });
		}
	}

	for (const state in nfa) {
		nfa[state].push(0);
	}

	{

		// states with the same contents are merged into the first of them
		const sameStates: any = {};

		for (const stateId in nfa) {
			// nothing can point to the start state: its offset is 0, which is the terminator
			if (stateId === '0') continue;
			const stateStr = JSON.stringify(nfa[stateId]);
	
			if (!sameStates[stateStr]) {
				sameStates[stateStr] = [stateId];
			} else {
				sameStates[stateStr].push(stateId);
			}
		}

		const mappings: any = {};

		for (const stateStr in sameStates) {
			const redirectToState = sameStates[stateStr][0];
			for (const removeState of sameStates[stateStr].slice(1)) {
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
	const ids: any = {};

	let idCounter = 0;
	for (let c = 0; c < length; c++) {
		const terminal = result[c];
		if (typeof terminal !== 'string') continue;
		result[c] = ids[terminal] = ids[terminal] || -(length + idCounter++);
	}

	return { table: result, ids, errors };
}

export const closure = (transitionTable: number[], input: number[]) => {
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

// Only a whole line can be a comment, "//" after ":=" is a part of the expression
const isComment = (line: string) => line.trim().startsWith('//');

// [name, ...other names, expression]
type Rule = [string, string, ...string[]];

// Lines are counted from 0
type GrammarError = { line: number, message: string };

const splitLines = (text: string) => text.split(/\r\n|\r|\n/);

// lines: where each of the rules is
export const parseRules = (grammar: string): { rules: Rule[], lines: number[], errors: GrammarError[] } => {

	const rules: Rule[] = [];
	const lines: number[] = [];
	const errors: GrammarError[] = [];

	splitLines(grammar).forEach((line, index) => {
		if (!line.trim() || isComment(line)) return;

		lexer.init(line);
		const token = lexer.nextToken();

		// ID is everything up to the expression: "name :=" or "name1, name2 :="
		if (!token?.ids.includes(Lexer.ID)) {
			errors.push({ line: index, message: 'expected "name := expression"' });
			return;
		}

		const start = token.text;
		const names = start.split(':')[0].split(',').map(x => x.trim().toUpperCase());
		// the lexer already has FRAG for the characters that no rule matches
		if (names.includes('FRAG')) {
			errors.push({ line: index, message: 'the name FRAG is reserved' });
			return;
		}

		const contents = line.slice(start.length).replace(/ /g, '');
		// @ts-ignore
		rules.push([...names, contents]);
		lines.push(index);
	});

	return { rules, lines, errors };
}

// Lines of the table, up to 100 characters each
const formatNumbers = (numbers: number[]): string => {
	const lines = [''];
	for (const number of numbers) {
		const item = `${number},`;
		const last = lines[lines.length - 1];
		if (!last) lines[lines.length - 1] = `    ${item}`;
		else if (last.length + item.length < 100) lines[lines.length - 1] += ` ${item}`;
		else lines.push(`    ${item}`);
	}
	return lines.join('\n').replace(/,$/, '');
}

type Options = {
	// false: generate plain JavaScript
	typescript?: boolean
};

export const parseGrammar = (grammar: string, { typescript = true }: Options = {}): { code: string, errors: string[] } => {

	const type = (code: string) => typescript ? code : '';

	const { rules: result, lines, errors: syntaxErrors } = parseRules(grammar);
	const { table, ids, errors: ruleErrors } = createTransitionTable(...result);
	const source = splitLines(grammar);
	const errors = [...syntaxErrors, ...ruleErrors.map(({ index, message }) => ({ line: lines[index], message }))]
		.sort((a, b) => a.line - b.line)
		.map(({ line, message }) => `line ${line + 1}: ${source[line].trim()}: ${message}`);

	const names = Array.from(new Set(result.flatMap((token: any) => token.slice(1) as string[])));

	// goes to the header of the generated code
	const description = splitLines(grammar.trim())
		.map(line => line.trimEnd())
		.join('\n')
		// keep the header open; "\/" means the same as "/" in a grammar
		.replace(/\*\//g, '*\\/');

	// not indented: this is how it goes to the output
	const code = `/*
${description}
*/

const transitionTable = new Int32Array([
${formatNumbers(table)}
]);
const transitionTableLength = ${table.length};
const startSet = ${JSON.stringify(closure(table, [0]))};

const closure = (input${type(': number[]')}) => {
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

const goto = (input${type(': number[]')}, code${type(': number')}) => {
    const output${type(': number[]')} = [];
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
const classSample${type(': number[]')} = [];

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
${type('type State = { set: number[], tokens: number[], next: Array<State | null | undefined> };\n\n')}const MAX_STATES = 2000;
const states = new Map${type('<string, State>')}();

const createState = (set${type(': number[]')})${type(': State')} => {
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

const computeNext = (state${type(': State')}, charClass${type(': number')})${type(': State | null')} => {
    // some grammars have exponentially many states, start over instead of eating all the memory
    if (states.size >= MAX_STATES) {
        states.clear();
        startState = createState(startSet);
    }
    const set = goto(state.set, classSample[charClass]);
    return state.next[charClass] = set.length ? createState(set) : null;
}

const fragIds = [-1];

// \\n, \\r\\n or \\r. In \\r\\n only the \\n counts
const isLineBreak = (input${type(': string')}, offset${type(': number')}) => {
    const code = input.charCodeAt(offset);
    return code === 10 || (code === 13 && input.charCodeAt(offset + 1) !== 10);
}

// Plain loops are faster here than some() and includes()
const hasCommon = (a${type(': number[]')}, b${type(': number[]')}) => {
    for (let i = 0; i < a.length; i++) {
        for (let j = 0; j < b.length; j++) {
            if (a[i] === b[j]) return true;
        }
    }
    return false;
}

${type(`export type Token = {
    // ids of all the rules that match. Shared between tokens, so do not change it
    ids: readonly number[],
    text: string,
    // index of the first character in the text
    start: number,
    // both start from 1
    line: number,
    column: number
};

`)}class Lexer {
    ${type('private ')}offset = 0;
    ${type('private ')}inputLen = 0;
    ${type('private ')}inputStr = '';
    ${type('private ')}line = 1;
    ${type('private ')}lineStart = 0;
    ${type('private ')}ignored${type(': number[]')} = [];

    static FRAG = -1;
${names.filter(name => name in ids).map(name => `    static ${name} = ${ids[name]};\n`).join('')}
    // nextToken() skips the tokens that have any of the ignored ids
    init = (input${type(': string')}, ...ignored${type(': number[]')}) => {
        this.offset = 0;
        this.inputStr = input;
        this.inputLen = input.length;
        this.line = 1;
        this.lineStart = 0;
        this.ignored = ignored;
    }

    // Can a token start here
    ${type('private ')}hasMatch = (offset${type(': number')}) => {
        const { inputLen, inputStr } = this;
        let state = startState;
        for (let c = offset; c < inputLen; c++) {
            const charClass = classOf[inputStr.charCodeAt(c) + 1];
            let next = state.next[charClass];
            if (next === undefined) next = computeNext(state, charClass);
            if (next === null) return false;
            if (next.tokens.length) return true;
            state = next;
        }
        return false;
    }

    nextToken = ()${type(': Token | undefined')} => {
        const { inputLen, inputStr, ignored } = this;

        while (this.offset < inputLen) {
            const { offset, line, lineStart } = this;
            const column = offset - lineStart + 1;

            let state = startState;
            let tokens${type(': number[] | undefined')};
            let end = offset;

            // The loop can read more than the token takes, so there are two positions: of the character and of the end
            let currentLine = line;
            let currentStart = lineStart;
            let endLine = line;
            let endStart = lineStart;

            for (let c = offset; c < inputLen; c++) {
                const code = inputStr.charCodeAt(c);
                const charClass = classOf[code + 1]; // codes in the table are shifted by 1
                let next = state.next[charClass];
                if (next === undefined) next = computeNext(state, charClass);
                if (next === null) break;
                state = next;
                if (code <= 13 && isLineBreak(inputStr, c)) {
                    currentLine++;
                    currentStart = c + 1;
                }
                if (state.tokens.length) {
                    tokens = state.tokens;
                    end = c + 1;
                    endLine = currentLine;
                    endStart = currentStart;
                }
            }

            if (!tokens) {
                // everything up to the next match is one token
                do {
                    if (isLineBreak(inputStr, end++)) {
                        this.line++;
                        this.lineStart = end;
                    }
                } while (end < inputLen && !this.hasMatch(end));
                this.offset = end;
                if (ignored.length && hasCommon(fragIds, ignored)) continue;
                return { ids: fragIds, text: inputStr.slice(offset, end), start: offset, line, column };
            }

            this.offset = end;
            this.line = endLine;
            this.lineStart = endStart;
            if (ignored.length && hasCommon(tokens, ignored)) continue;
            return { ids: tokens, text: inputStr.slice(offset, end), start: offset, line, column };
        }

        return;
    }

    // The place right after the last token. When there are no more tokens, the end of the text
    getPosition = () => {
        const { offset, line, lineStart } = this;
        return { start: offset, line, column: offset - lineStart + 1 };
    }
}

export default Lexer;`;

	return { code, errors };
}
