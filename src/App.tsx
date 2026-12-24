import { useState } from "react";
import { parseGrammar } from "./generator";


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
