# Lexer generator

[![CI](https://github.com/angrycoding/lexer-generator/actions/workflows/ci.yml/badge.svg)](https://github.com/angrycoding/lexer-generator/actions/workflows/ci.yml)

Describe your tokens with regular expressions and get a lexer: one TypeScript or JavaScript file with no dependencies.

**[Try it in the browser](https://angrycoding.github.io/lexer-generator/)**: edit a grammar, see the tokens as you type, download the result.

[![Demo page: a grammar, a text and its tokens](docs/screenshot.png)](https://angrycoding.github.io/lexer-generator/)

- **Nothing to install.** The generated file is self-contained, copy it into your project.
- **Longest match wins**, so `<=` is one token and not `<` followed by `=`.
- **Every matching rule is reported.** With `keyword := if` and `id := [a-z]+`, the text `if` is both.
- **Never stops on bad input.** Characters that no rule matches come back as `FRAG` tokens.
- **You can see how it works.** The demo page draws the automaton of a rule and walks through a text step by step.
- **Mistakes are visible.** Broken rules are listed with the reason, the other rules keep working.

## Quick start

1. Open the [demo page](https://angrycoding.github.io/lexer-generator/) and enter a grammar:

   ```
   number := \d+(\.\d+)?
   name := [a-z]\w*
   operator := [+*/=()\-]
   space := \s+
   ```

2. Download `lexer.ts` or `lexer.js`.

3. Use it:

   ```js
   import Lexer from './lexer';

   const lexer = new Lexer();
   lexer.init('x = 2.5');

   for (let token; (token = lexer.nextToken());) {
     if (token.includes(Lexer.SPACE)) continue;
     const text = token[token.length - 1];
     console.log(text, token.includes(Lexer.NUMBER));
   }

   // x false
   // = false
   // 2.5 true
   ```

## Generated lexer

| Member | Description |
| --- | --- |
| `init(text)` | Sets the text and starts from its beginning |
| `nextToken()` | Returns the next token, or `undefined` at the end of the text |
| `Lexer.NAME` | Id of the rule `name`. Names are converted to upper case |
| `Lexer.FRAG` | Id of a character that no rule matches |

A token is an array: ids of all the rules that match, then the text.

```js
[Lexer.NUMBER, '2.5']
[Lexer.KEYWORD, Lexer.ID, 'if']   // two rules match
[Lexer.FRAG, '?']                 // no rule matches
```

The order of the ids is not specified, so check them with `token.includes(Lexer.ID)`. The text is always the last item. To give one rule priority over another, check it first:

```js
if (token.includes(Lexer.KEYWORD)) {
  // a keyword
} else if (token.includes(Lexer.ID)) {
  // any other name
}
```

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
| JSON | **33** | 28 | 11 |
| Program code | **31** | 20 | 9 |

Measured on texts of a million characters with Node.js 24, averages of two runs. All three split the texts into the same tokens. They do not do exactly the same work: Moo also counts lines and columns, Chevrotain records offsets, and the generated lexer returns only ids and text. Your grammar and computer will give other numbers, so run [the benchmark](benchmark/run.ts) yourself:

```bash
yarn install
cd benchmark
yarn install
yarn start
```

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
```

Every push to `main` is tested and then published to the [demo page](https://angrycoding.github.io/lexer-generator/).

The tests run generated lexers on sample texts, compare character classes with `RegExp` on all 65536 characters, and compare 300 random expressions with `RegExp`.

To generate code from a script, call `parseGrammar` from [src/generator.ts](src/generator.ts):

```ts
const { code, errors } = parseGrammar('number := \\d+', { typescript: false });
```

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
