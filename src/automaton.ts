import { closure, createTransitionTable, expandReferences, parseRules } from './generator';

// [first character code, last character code]
type Range = [number, number];

type Edge = { from: number, to: number, ranges: Range[] };

export type Automaton = {
	// state -> can a token end here. State 0 is the start
	accepting: boolean[],
	edges: Edge[]
};

const MAX_STATES = 200;
const LAST_CODE = 65535;

// Transitions of a set of table offsets, see goto() in the generated code.
// Codes in the table are shifted by 1
const readTransitions = (table: number[], set: number[]) => {
	const result: Array<{ first: number, last: number, target: number }> = [];
	for (const offset of set) {
		for (let c = Math.abs(offset); c < table.length; c++) {
			const first = table[c];
			if (first === 0) break;
			if (first < 0) continue;
			const isRange = table[c + 1] > 0;
			result.push({
				first: first - 1,
				last: (isRange ? table[c + 1] : first) - 1,
				target: table[c + (isRange ? 2 : 1)]
			});
			c += isRange ? 2 : 1;
		}
	}
	return result;
}

// Merges ranges that touch each other
const mergeRanges = (ranges: Range[]): Range[] => {
	const result: Range[] = [];
	for (const [ first, last ] of [...ranges].sort((a, b) => a[0] - b[0])) {
		const previous = result[result.length - 1];
		if (previous && first <= previous[1] + 1) {
			previous[1] = Math.max(previous[1], last);
		} else {
			result.push([first, last]);
		}
	}
	return result;
}

// Puts states that behave in the same way into the same group. Returns state -> group
const minimize = (accepting: boolean[], next: number[][]): number[] => {
	let groups = accepting.map(Number);
	for (let count = 0;;) {
		const ids = new Map<string, number>();
		groups = groups.map((group, state) => {
			const key = [group, ...next[state].map(x => x < 0 ? -1 : groups[x])].join();
			if (!ids.has(key)) ids.set(key, ids.size);
			return ids.get(key)!;
		});
		if (ids.size === count) return groups;
		count = ids.size;
	}
}

// The smallest deterministic automaton of one rule
export const createAutomaton = (grammar: string, name: string): { automaton?: Automaton, error?: string } => {

	const { rules } = parseRules(grammar);
	const expressions = new Map<string, string>();
	for (const rule of rules) {
		for (const x of rule.slice(0, -1)) {
			if (!expressions.has(x)) expressions.set(x, rule[rule.length - 1]);
		}
	}

	let table: number[];
	try {
		const { table: result, errors } = createTransitionTable(...rules.filter(x => x.slice(0, -1).includes(name)).map(rule => (
			[name, expandReferences(rule[rule.length - 1], expressions, [name])] as [string, string]
		)));
		if (errors.length) return { error: errors[0].message };
		table = result;
	} catch (e) {
		return { error: String(e) };
	}

	if (!table.length) return { error: `unknown rule ${name}` };

	const sets = [closure(table, [0])];
	const ids = new Map([[sets[0].join(), 0]]);

	// characters between two neighbour borders are never told apart
	const borders = new Set<number>([0, LAST_CODE + 1]);
	const allTransitions = readTransitions(table, table.map((x, index) => index).filter(x => !x || table[x - 1] === 0));
	for (const { first, last } of allTransitions) borders.add(first).add(last + 1);
	const starts = Array.from(borders).sort((a, b) => a - b);
	const classes = starts.slice(0, -1).map((start, index): Range => [start, starts[index + 1] - 1]);

	const next: number[][] = [];
	for (let state = 0; state < sets.length; state++) {
		const transitions = readTransitions(table, sets[state]);
		next.push(classes.map(([ code ]) => {
			const targets = new Set(transitions.filter(x => code >= x.first && code <= x.last).map(x => x.target));
			if (!targets.size) return -1;
			const set = closure(table, Array.from(targets)).sort((a, b) => a - b);
			const key = set.join();
			if (!ids.has(key)) {
				ids.set(key, sets.length);
				sets.push(set);
			}
			return ids.get(key)!;
		}));
		if (sets.length > MAX_STATES) return { error: `more than ${MAX_STATES} states` };
	}

	const isAccepting = sets.map(set => set.some(x => Math.abs(x) >= table.length));
	const groups = minimize(isAccepting, next);

	// number the groups in the order in which they can be reached
	const numbers = new Map([[groups[0], 0]]);
	const accepting: boolean[] = [];
	const edges: Edge[] = [];

	for (const [ group, from ] of numbers) {
		const state = groups.indexOf(group);
		accepting[from] = isAccepting[state];
		const ranges = new Map<number, Range[]>();
		next[state].forEach((target, index) => {
			if (target < 0) return;
			const targetGroup = groups[target];
			if (!numbers.has(targetGroup)) numbers.set(targetGroup, numbers.size);
			const to = numbers.get(targetGroup)!;
			ranges.set(to, [...(ranges.get(to) || []), classes[index]]);
		});
		for (const [ to, x ] of ranges) edges.push({ from, to, ranges: mergeRanges(x) });
	}

	return { automaton: { accepting, edges } };
}

// Goes through the text from its beginning, as the lexer does.
// path: visited states, matched: length of the token, 0 if there is none
export const walk = ({ accepting, edges }: Automaton, text: string): { path: number[], matched: number } => {
	const path = [0];
	let matched = 0;
	for (let c = 0; c < text.length; c++) {
		const code = text.charCodeAt(c);
		const edge = edges.find(({ from, ranges }) => (
			from === path[c] && ranges.some(([ first, last ]) => code >= first && code <= last)
		));
		if (!edge) break;
		path.push(edge.to);
		if (accepting[edge.to]) matched = c + 1;
	}
	return { path, matched };
}

const inverse = (ranges: Range[]): Range[] => {
	const result: Range[] = [];
	let start = 0;
	for (const [ first, last ] of ranges) {
		if (first > start) result.push([start, first - 1]);
		start = last + 1;
	}
	if (start <= LAST_CODE) result.push([start, LAST_CODE]);
	return result;
}

const describeCode = (code: number): string => {
	if (code === 32) return '␣';
	if (code === 9) return '\\t';
	if (code === 10) return '\\n';
	if (code === 13) return '\\r';
	const character = String.fromCharCode(code);
	if (/[\p{L}\p{N}\p{P}\p{S}]/u.test(character)) return character;
	return code < 256 ? '\\x' + code.toString(16).padStart(2, '0') : '\\u' + code.toString(16).padStart(4, '0');
}

export const describeCharacter = (character: string) => describeCode(character.charCodeAt(0));

const ESCAPES = [/\d/, /\w/, /\s/].map((regexp, index) => {
	const ranges: Range[] = [];
	for (let code = 0; code <= LAST_CODE; code++) {
		if (regexp.test(String.fromCharCode(code))) ranges.push([code, code]);
	}
	return { name: 'dws'[index], ranges: mergeRanges(ranges) };
});

// Short text for an arrow: "a–z", "\d", "not \n"
export const describeRanges = (ranges: Range[]): string => {
	const sorted = mergeRanges(ranges);
	const opposite = inverse(sorted);
	if (!opposite.length) return 'any';
	for (const { name, ranges } of ESCAPES) {
		if (String(ranges) === String(sorted)) return '\\' + name;
		if (String(ranges) === String(opposite)) return '\\' + name.toUpperCase();
	}
	if (sorted[0][0] === 0 && sorted[sorted.length - 1][1] === LAST_CODE) return 'not ' + describeRanges(opposite);
	const parts = sorted.map(([ first, last ]) => {
		if (first === last) return describeCode(first);
		return describeCode(first) + (last > first + 1 ? '–' : '') + describeCode(last);
	});
	// single characters are written together, ranges are separated
	return parts.reduce((text, part, index) => (
		text + (index && (part.includes('–') || parts[index - 1].includes('–') || part === '␣') ? ' ' : '') + part
	), '');
}
