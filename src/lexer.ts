/*
// Beginning of a rule, everything up to the expression: "name :=" or "name1, name2 :="
// Run "yarn updateLexer" after changing this file
space:=[\x20\t]
name:=[a-zA-Z$_][a-zA-Z$_0-9]*
id:={space}*{name}({space}*,{space}*{name})*{space}*:={space}*
*/

const transitionTable = new Int32Array([
    -35,
    33,
    -181,
    10,
    -181,
    98,
    123,
    -20,
    66,
    91,
    -20,
    37,
    -20,
    96,
    -20,
    33,
    -46,
    10,
    -46,
    0,
    -182,
    98,
    123,
    -20,
    66,
    91,
    -20,
    37,
    -20,
    96,
    -20,
    49,
    58,
    -20,
    0,
    98,
    123,
    -59,
    66,
    91,
    -59,
    37,
    -59,
    96,
    -59,
    0,
    -35,
    33,
    -46,
    10,
    -46,
    0,
    -74,
    -87,
    33,
    -90,
    10,
    -90,
    0,
    -52,
    98,
    123,
    -59,
    66,
    91,
    -59,
    37,
    -59,
    96,
    -59,
    49,
    58,
    -59,
    0,
    -169,
    33,
    -74,
    10,
    -74,
    0,
    -74,
    -128,
    33,
    -131,
    10,
    -131,
    0,
    45,
    -96,
    0,
    -87,
    33,
    -90,
    10,
    -90,
    0,
    -102,
    33,
    -96,
    10,
    -96,
    0,
    98,
    123,
    -113,
    66,
    91,
    -113,
    37,
    -113,
    96,
    -113,
    0,
    -80,
    98,
    123,
    -113,
    66,
    91,
    -113,
    37,
    -113,
    96,
    -113,
    49,
    58,
    -113,
    0,
    45,
    -137,
    0,
    -128,
    33,
    -131,
    10,
    -131,
    0,
    -143,
    33,
    -137,
    10,
    -137,
    0,
    98,
    123,
    -154,
    66,
    91,
    -154,
    37,
    -154,
    96,
    -154,
    0,
    -80,
    98,
    123,
    -154,
    66,
    91,
    -154,
    37,
    -154,
    96,
    -154,
    49,
    58,
    -154,
    0,
    59,
    -172,
    0,
    62,
    -175,
    0,
    -183,
    33,
    -175,
    10,
    -175,
    0
]);
const transitionTableLength = 181;
const startSet = [0, -35];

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
            } else if (second < 0) {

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
type State = {
    set: number[],
    tokens: number[],
    next: Array < State | null | undefined >
};

const MAX_STATES = 2000;
const states = new Map < string,
    State > ();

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

    static SPACE = -181;
    static NAME = -182;
    static ID = -183;

    init = (input: string) => {
        this.offset = 0;
        this.inputStr = input;
        this.inputLen = input.length;
    }

    nextToken = () => {

        const {
            inputLen,
            inputStr,
            offset
        } = this;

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
