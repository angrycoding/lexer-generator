// What `import ... from 'ts-lexer-generator'` gives
import type * as Api from './types.d.ts';
import * as generator from '../src/generator';

export const parseGrammar: typeof Api.parseGrammar = generator.parseGrammar;
