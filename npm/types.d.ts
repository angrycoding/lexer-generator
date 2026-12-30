export type Options = {
	/** `false`: generate plain JavaScript. Default: `true` */
	typescript?: boolean
};

export type Result = {
	/** Source code of the lexer: an ES module with the class `Lexer` as its default export */
	code: string,
	/** Broken rules as `line 2: name := (a: expected )`. They are left out of `code`, the other rules keep working */
	errors: string[]
};

/** Turns a grammar, one `name := expression` per line, into the source code of a lexer */
export const parseGrammar: (grammar: string, options?: Options) => Result;
