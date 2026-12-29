---
name: ts-lexer-generator
description: Generate a lexer (tokenizer, scanner) in TypeScript or JavaScript from regular expressions, as one file with no runtime dependencies. Use when a project needs to split text into tokens for a parser, a template or query language, a config format or syntax highlighting, or when it already has a .grammar file for ts-lexer-generator.
---

# Lexer generator

Turns a grammar, one `name := expression` per line, into one self-contained file.

## When to use

- You need tokens for a parser, an expression evaluator, a DSL or a highlighter.
- You are about to write a tokenizer by hand, or a long `RegExp` with many groups.

## When not to use

- The format already has a parser: JSON, CSV, YAML, JavaScript.
- You need a syntax tree: this makes only the lexer.
- Tokens depend on context, such as nested comments or template strings: there are no modes or states.
- Rules need lookahead, lazy quantifiers or backreferences.

## Minimal example

`tokens.grammar`:

```
number := \d+(\.\d+)?
keyword := if|else
id := [a-z]\w*
string := "([^"\\]|\\.)*"
space := \s+
```

```bash
npx ts-lexer-generator tokens.grammar -o lexer.ts
```

The output is TypeScript for `.ts` and `.mts`, JavaScript for `.js` and `.mjs`. With broken rules the command prints the reasons, writes nothing and exits with code 1.

```ts
import Lexer from './lexer';

const lexer = new Lexer();
lexer.init('if x1 "a b"');

for (let token; (token = lexer.nextToken());) {
	const { ids, text, line, column } = token;
	if (ids.includes(Lexer.SPACE)) continue;
	if (ids.includes(Lexer.FRAG)) throw new Error(`unexpected ${text} at ${line}:${column}`);
	if (ids.includes(Lexer.KEYWORD)) console.log('keyword', text);
	else if (ids.includes(Lexer.ID)) console.log('id', text);
	else console.log('other', text);
}
```

## Common mistakes

| Mistake | Correct |
| --- | --- |
| Reading `token.type` or `token.value` | A token is `{ ids, text, start, line, column }` |
| Checking `token.ids[0] === Lexer.ID` | Several rules can match and their order is not specified: `token.ids.includes(Lexer.ID)` |
| Expecting the first rule to win | The longest match wins. For equal lengths all ids are returned, check the more important one first |
| `Lexer.number` | Names are in upper case: `Lexer.NUMBER` |
| A space in an expression | Spaces are ignored, write `\x20` |
| Waiting for an exception on bad input | A character that no rule matches is a `Lexer.FRAG` token |
| Counting lines and columns by hand | Every token has `line` and `column` from 1, and `start`, its index in the text |
| Counting the position of an unexpected end by hand | `nextToken()` returned `undefined`: `lexer.getPosition()` is `{ start, line, column }` of the end |
| Printing the `text` of a `FRAG` that is an emoji | It is a half of the character: `String.fromCodePoint(input.codePointAt(token.start))` |
| `import './lexer.js'` when Node.js runs `.ts` files without a build | `import './lexer.ts'`. For `tsc`, Vite and esbuild `./lexer.js` is right |
| Changing `token.ids` | The array is shared between tokens, copy it first |
| `^`, `$`, `(?:...)`, `*?`, `\b`, `\uXXXX` | Not supported. `^` and `$` are ordinary characters outside of `[...]` |
| `.` for "any character except a line break" | `.` matches line breaks too, use `[^\r\n]` |
| A comment after a rule on the same line | A comment is a separate line that starts with `//` |
| Editing the generated file | Edit the grammar and run the command again |

Full syntax: https://github.com/angrycoding/lexer-generator#grammar
