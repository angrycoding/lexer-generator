import { useDeferredValue, useMemo, useState } from "react";
import { parseGrammar } from "./generator";
import examples from "./examples";
import AutomatonView from "./AutomatonView";
import "./App.css";

const REPOSITORY = 'https://github.com/angrycoding/lexer-generator';
const MAX_TOKENS = 2000;
const COLORS = 8;

type Token = { names: string[], text: string, line: number, column: number, color: number };

// Runs the generated lexer on the text
const tokenize = (grammar: string, input: string, ignored: string[] = []): { names: string[], tokens: Token[], isCut: boolean } => {
	const { code } = parseGrammar(grammar, { typescript: false });
	const Lexer = new Function(code.replace('export default Lexer;', 'return Lexer;'))();
	const names = Object.keys(Lexer).filter(name => name !== 'FRAG');
	const lexer = new Lexer();
	// a name can be left from another grammar
	lexer.init(input, ...ignored.filter(name => names.includes(name)).map(name => Lexer[name]));
	const tokens: Token[] = [];
	for (let token: any; (token = lexer.nextToken());) {
		if (tokens.length === MAX_TOKENS) return { names, tokens, isCut: true };
		const matched = names.filter(name => token.ids.includes(Lexer[name]));
		tokens.push({
			names: matched,
			text: token.text,
			line: token.line,
			column: token.column,
			color: matched.length ? names.indexOf(matched[0]) % COLORS : -1
		});
	}
	return { names, tokens, isCut: false };
}

// Makes whitespace visible in the list of tokens
const printable = (text: string) => (
	text.replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/ /g, '␣')
);

const label = ({ names }: Token) => names.join(', ') || 'FRAG';

const colorClass = ({ color }: Token) => color < 0 ? 'token frag' : `token color${color}`;

const App = () => {

	const [ grammar, setGrammar ] = useState(examples[0].grammar);
	const [ input, setInput ] = useState(examples[0].input);
	const [ typescript, setTypescript ] = useState(true);
	const [ copyStatus, setCopyStatus ] = useState('');
	const [ ignored, setIgnored ] = useState<string[]>([]);

	// keeps typing smooth while the lexer is being generated
	const deferredGrammar = useDeferredValue(grammar);
	const deferredInput = useDeferredValue(input);

	const { code, errors } = useMemo(() => parseGrammar(deferredGrammar, { typescript }), [deferredGrammar, typescript]);
	const all = useMemo(() => tokenize(deferredGrammar, deferredInput), [deferredGrammar, deferredInput]);
	const { names } = all;
	const { tokens, isCut } = useMemo(() => (
		ignored.length ? tokenize(deferredGrammar, deferredInput, ignored) : all
	), [all, deferredGrammar, deferredInput, ignored]);
	const initArguments = ['text', ...names.filter(name => ignored.includes(name)).map(name => `Lexer.${name}`)].join(', ');

	// the longest token is the most interesting one to follow, unless it is too long to step through
	const getSample = (name: string) => all.tokens
		.filter(x => x.names.includes(name) && x.text.length <= 40)
		.reduce((result, { text }) => text.length > result.length ? text : result, '');

	const fileName = typescript ? 'lexer.ts' : 'lexer.js';

	const selectExample = (index: number) => {
		setGrammar(examples[index].grammar);
		setInput(examples[index].input);
	}

	const toggleIgnored = (name: string) => {
		setIgnored(ignored.includes(name) ? ignored.filter(x => x !== name) : [...ignored, name]);
	}

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(code);
			setCopyStatus('Copied');
		} catch (e) {
			setCopyStatus('Could not copy');
		}
		setTimeout(() => setCopyStatus(''), 2000);
	}

	const download = () => {
		const url = URL.createObjectURL(new Blob([code], { type: 'text/plain' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = fileName;
		link.click();
		URL.revokeObjectURL(url);
	}

	return <>
		<header>
			<div>
				<h1>Lexer generator</h1>
				<p>Describe tokens with regular expressions, get a lexer with no dependencies.</p>
			</div>
			<nav>
				<a href={`${REPOSITORY}#grammar`}>Grammar reference</a>
				<a href={REPOSITORY}>GitHub</a>
			</nav>
		</header>

		<main>
			<div className="examples">
				<span>Examples</span>
				{examples.map(({ title, ...example }, index) => (
					<button
						key={title}
						aria-pressed={example.grammar === grammar && example.input === input}
						onClick={() => selectExample(index)}
					>{title}</button>
				))}
			</div>

			<div className="columns">
				<section>
					<h2><label htmlFor="grammar">Grammar</label></h2>
					<textarea
						id="grammar"
						spellCheck={false}
						autoCapitalize="off"
						value={grammar}
						aria-describedby="errors"
						onChange={e => setGrammar(e.target.value)}
					/>
					<div id="errors" role="status">
						{errors.length > 0 && <pre className="errors">{errors.join('\n')}</pre>}
					</div>
				</section>

				<section>
					<h2><label htmlFor="input">Text to split</label></h2>
					<textarea
						id="input"
						spellCheck={false}
						autoCapitalize="off"
						value={input}
						onChange={e => setInput(e.target.value)}
					/>
				</section>
			</div>

			<section>
				<h2>Tokens <small>{isCut ? `first ${MAX_TOKENS}` : tokens.length}</small></h2>
				{names.length > 0 && <div className="ignored" role="group" aria-label="Rules to skip">
					<span>Skip</span>
					{names.map(name => (
						<button key={name} aria-pressed={ignored.includes(name)} onClick={() => toggleIgnored(name)}>{name}</button>
					))}
					<code>lexer.init({initArguments})</code>
				</div>}
				{tokens.length > 0 ? <ol className="tokens">
					{tokens.map((token, index) => (
						<li key={index} className={colorClass(token)}>
							<code>{printable(token.text)}</code>
							<span>{label(token)} <small title="Line and column">{token.line}:{token.column}</small></span>
						</li>
					))}
				</ol> : <p className="empty">{all.tokens.length ? 'All tokens are skipped.' : 'Type some text to see its tokens.'}</p>}
				{tokens.some(x => !x.names.length) && <p className="hint">
					FRAG is a part of the text that no rule matches.
				</p>}
			</section>

			{names.length > 0 && <AutomatonView
				grammar={deferredGrammar}
				names={names}
				getSample={getSample}
			/>}

			<section>
				<div className="codeHeader">
					<h2>Generated lexer</h2>
					<div className="actions">
						<span role="status">{copyStatus}</span>
						<button aria-pressed={typescript} onClick={() => setTypescript(true)}>TypeScript</button>
						<button aria-pressed={!typescript} onClick={() => setTypescript(false)}>JavaScript</button>
						<button onClick={copy}>Copy</button>
						<button className="primary" onClick={download}>Download {fileName}</button>
					</div>
				</div>
				<pre className="code" tabIndex={0} aria-label="Generated code">{code}</pre>
			</section>
		</main>
	</>;
}

export default App;
