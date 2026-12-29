# Lexer generator

[![CI](https://github.com/angrycoding/lexer-generator/actions/workflows/ci.yml/badge.svg)](https://github.com/angrycoding/lexer-generator/actions/workflows/ci.yml)

Writing a tokenizer by hand is slow and easy to get wrong. Describe your tokens with regular expressions instead and get a lexer: one fast TypeScript or JavaScript file with no dependencies.

**[Try it in the browser](https://angrycoding.github.io/lexer-generator/)**: edit a grammar, see the tokens as you type, download the result. Or make it from the command line:

```bash
npx ts-lexer-generator tokens.grammar -o lexer.ts
```

[![Demo page: a grammar, a text and its tokens](docs/screenshot.png)](https://angrycoding.github.io/lexer-generator/)

- **No dependencies in your project.** The generated file is self-contained.
- **Longest match wins**, so `<=` is one token and not `<` followed by `=`.
- **Every matching rule is reported.** With `keyword := if` and `id := [a-z]+`, the text `if` is both.
- **Positions included.** Every token knows its line and column.
- **Never stops on bad input.** Characters that no rule matches come back as `FRAG` tokens.
- **You can see how it works.** The demo page draws the automaton of a rule and walks through a text step by step.
- **Mistakes are visible.** Broken rules are listed with the reason, the other rules keep working.

## Quick start

Requires Node.js 18.3 or newer. Works in an empty folder.

1. Save the grammar as `tokens.grammar`:

   ```
   number := \d+(\.\d+)?
   name := [a-z]\w*
   operator := [+*/=()\-]
   space := \s+
   ```

2. Make the lexer:

   ```bash
   npx ts-lexer-generator tokens.grammar -o lexer.mjs
   ```

3. Save this as `example.mjs`:

   ```js
   import Lexer from './lexer.mjs';

   const lexer = new Lexer();
   lexer.init('x = 2.5');

   for (let token; (token = lexer.nextToken());) {
     if (token.ids.includes(Lexer.SPACE)) continue;
     console.log(token.text, token.ids.includes(Lexer.NUMBER), `${token.line}:${token.column}`);
   }
   ```

4. Run it with `node example.mjs`:

   ```
   x false 1:1
   = false 1:3
   2.5 true 1:5
   ```

No command line at hand? The [demo page](https://angrycoding.github.io/lexer-generator/) makes the same file.

## Command line

```bash
npx ts-lexer-generator <grammar> -o <lexer>
```

The extension of the output file sets the language: `.ts` and `.mts` for TypeScript, `.js` and `.mjs` for JavaScript. The file is an ES module.

How to import a TypeScript lexer depends on what runs your code:

| | Import |
| --- | --- |
| `tsc`, Vite, esbuild, `tsx` | `./lexer.js` |
| `node file.ts`, without a build | `./lexer.ts`, and `"allowImportingTsExtensions": true` with `"noEmit": true` in `tsconfig.json` to check types |

An existing file is overwritten, so change the grammar and not the lexer.

If a rule is broken, the command prints the reason, writes nothing and exits with code 1.

To keep the lexer up to date, install the package with `npm install -D ts-lexer-generator` and add a script to `package.json`:

```json
"scripts": {
  "lexer": "ts-lexer-generator src/tokens.grammar -o src/lexer.ts"
}
```

## Use from code

```js
import { parseGrammar } from 'ts-lexer-generator';

const { code, errors } = parseGrammar('number := \\d+', { typescript: false });
```

`code` is the source of the lexer, TypeScript by default. `errors` lists the broken rules: they are left out of `code`, and the other rules keep working.

## Generated lexer

| Member | Description |
| --- | --- |
| `init(text)` | Sets the text and starts from its beginning |
| `nextToken()` | Returns the next token, or `undefined` at the end of the text |
| `getPosition()` | `{ start, line, column }` of the next token. After the last token, of the end of the text |
| `Lexer.NAME` | Id of the rule `name`. Names are converted to upper case |
| `Lexer.FRAG` | Id of a character that no rule matches |

A token is an object:

| Field | Description |
| --- | --- |
| `ids` | Ids of all the rules that match |
| `text` | Text of the token |
| `start` | Index of its first character in the text |
| `line` `column` | Position of the first character, both start from 1 |

```js
{ ids: [Lexer.NUMBER], text: '2.5', start: 4, line: 1, column: 5 }
{ ids: [Lexer.KEYWORD, Lexer.ID], text: 'if', start: 0, line: 1, column: 1 }   // two rules match
{ ids: [Lexer.FRAG], text: '?', start: 0, line: 1, column: 1 }                 // no rule matches
```

The order of the ids is not specified, so check them with `token.ids.includes(Lexer.ID)`. To give one rule priority over another, check it first:

```js
if (token.ids.includes(Lexer.KEYWORD)) {
  // a keyword
} else if (token.ids.includes(Lexer.ID)) {
  // any other name
} else if (token.ids.includes(Lexer.FRAG)) {
  throw new Error(`Unexpected ${token.text} at ${token.line}:${token.column}`);
}
```

Tokens share the arrays of `ids`, so do not change them. Columns are counted in UTF-16 code units, and `\n`, `\r\n` and `\r` are line breaks. A TypeScript lexer also exports the type `Token`.

Ids change when the grammar changes, so always refer to them by name.

## Grammar

One rule per line: `name := expression`.

```
digit := \d
number := {digit}+(\.{digit}+)?
plus, operator := \+
```

- A name consists of letters, digits, `_` and `$`, and does not start with a digit. Case does not matter. `FRAG` is reserved, using it is an error.
- `{digit}` inserts another rule. Rules can go in any order, but cannot refer to themselves.
- Several names separated by commas give the token several ids.
- **Spaces are ignored**, also inside of expressions. Write a space as `\x20`.
- A line that starts with `//` is a comment. It has to be a separate line: after `:=` the `//` is a part of the expression.

### Expressions

| Syntax | Matches |
| --- | --- |
| `abc` | The text `abc` |
| `ab\|c` | `ab` or `c` |
| `(ab)+` | A group |
| `.` | Any character, including line breaks |
| `[a-z_]` | One of the characters |
| `[^a-z]` | Any character except these |
| `a*` `a+` `a?` | Zero or more, one or more, zero or one |
| `a{3}` `a{2,5}` `a{2,}` `a{,5}` | Exactly 3, from 2 to 5, 2 or more, up to 5 |
| `\d` `\w` `\s` | Digit, word character, whitespace including line breaks |
| `\D` `\W` `\S` | The opposite of the above |
| `\t` `\n` `\r` | Tab, line feed, carriage return |
| `\x41` | Character by its two-digit hex code |
| `\.` `\*` `\\` | The character itself |
| `{name}` | Another rule |

All of the escapes work inside of `[...]` too.

### Differences from RegExp

- `^` and `$` are ordinary characters outside of `[...]`: a rule always matches from the current position.
- Lazy quantifiers, lookaround, backreferences, flags and `(?:...)` are not supported.
- `\uXXXX` is not supported, type the character itself instead.
- Characters are UTF-16 code units as in JavaScript strings, so `.` matches one half of an emoji.
- A rule never produces an empty token, even if its expression can match an empty text.

### Recipes

```
string := "([^"\\]|\\.)*"
line_comment := //[^\r\n]*
block_comment := /\*([^*]|\*+[^*/])*\*+/
float := \d+(\.\d+)?([eE][+\-]?\d+)?
indent := [\x20\t]+
newline := \r\n|\r|\n
```

## Speed

Millions of characters per second, more is better:

| Text | Generated lexer | [Chevrotain](https://github.com/Chevrotain/chevrotain) 13.7 | [Moo](https://github.com/no-context/moo) 0.5 |
| --- | --- | --- | --- |
| JSON | **32** | 27 | 11 |
| Program code | **34** | 20 | 9 |

Measured on texts of a million characters with Node.js 24, averages of two runs. All three split the texts into the same tokens. They do not do exactly the same work: Moo and the generated lexer count lines and columns, Chevrotain records only offsets. Your grammar and computer will give other numbers, so run [the benchmark](benchmark/run.ts) yourself:

```bash
yarn install
cd benchmark
yarn install
yarn start
```

## FAQ

### How do I skip whitespace and comments?

Give them their own rules and skip these tokens in the loop: `if (token.ids.includes(Lexer.SPACE)) continue;`. Without a rule for spaces every space comes back as `FRAG`.

### How do I tell keywords from identifiers?

Write both rules, `keyword := if|else` and `id := [a-z]+`. The text `if` gets both ids, so check `Lexer.KEYWORD` first. The text `iffy` is only an `ID`, because the longest match wins.

### How do I report a syntax error?

A `FRAG` token is a character that no rule matches. The lexer does not stop at it, so your code decides what to do. Its `line` and `column` tell the user where the mistake is.

### How do I report an unexpected end of the text?

`nextToken()` returns `undefined` there, so ask the lexer for the position:

```js
const { line, column } = lexer.getPosition();
throw new Error(`Unexpected end at ${line}:${column}`);
```

### Why does an emoji come back as two `FRAG` tokens?

A `FRAG` is one UTF-16 code unit, and an emoji takes two. To show the whole character, take it from the text by the position of the first token:

```js
String.fromCodePoint(text.codePointAt(token.start)) // text is what you passed to init()
```

### How do I get the position of a token?

Every token has `line` and `column`, both start from 1, and `start`, its index in the text.

### Does it build a parser too?

No, only a lexer. Pass its tokens to a parser of your own.

### Why does my rule with a space not match?

Spaces in a grammar are ignored. Write `\x20` instead.

## How it works

1. Each expression is parsed into a syntax tree ([src/re2ast](src/re2ast/index.ts)).
2. All the trees are turned into one nondeterministic automaton ([src/ast2nfa](src/ast2nfa/index.ts)).
3. The automaton is packed into a flat array of numbers and written out together with a small runtime ([src/generator.ts](src/generator.ts)).
4. The runtime builds a deterministic automaton while it reads the text. Every state is computed once and then reused, and the number of kept states is limited.

The grammar itself is read by [a lexer](src/lexer.ts) made with this generator from [its own grammar](src/lexer.grammar).

## Development

Requires Node.js 23 or newer and Yarn 1.

```bash
yarn install
yarn start       # demo page with live reload
yarn runTests    # all tests
yarn typecheck   # check types
yarn build       # build the demo page
yarn updateLexer # make src/lexer.ts from src/lexer.grammar
yarn testPackage # pack the npm package and follow the quick start in an empty folder
```

Every push to `main` is tested and then published to the [demo page](https://angrycoding.github.io/lexer-generator/).

The tests run generated lexers on sample texts, compare character classes with `RegExp` on all 65536 characters, and compare 300 random expressions with `RegExp`.

Found a bug? [Open an issue](https://github.com/angrycoding/lexer-generator/issues) with the grammar and the text that show it.

## License

The generator is licensed under [Apache 2.0](LICENSE).

The lexers you generate are yours: as an exception to the license, the generated code, including the runtime in it, can be used, changed and distributed for any purpose without any conditions, attribution or license notice. It is provided "as is", without warranties of any kind.

## Support the project

If this project is useful to you, a star helps other people find it. You can also [sponsor me on GitHub](https://github.com/sponsors/angrycoding) ❤️ or donate in crypto:

| Coin     | Network           | Address                                            |
| -------- | ----------------- | -------------------------------------------------- |
| **BTC**  | Bitcoin           | `bc1q9yqu9c3txnsc7jm485lpyn5a4fmjwz7p4ay8s8`       |
| **ETH**  | Ethereum          | `0xdaA3D5D388A0E92FfaA76B72597F33e9D38E5783`       |
| **USDT** | Ethereum (ERC-20) | `0xdaA3D5D388A0E92FfaA76B72597F33e9D38E5783`       |
| **USDT** | TON               | `UQDQR5ZmeVGIUFZB0KB3BXJMso9G4ffAJt0zylQegt4F-cC1` |

> ⚠️ Send each coin **only on the network listed**, or the funds may be lost. Please don't send NFTs.
