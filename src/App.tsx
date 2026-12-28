import { useState } from "react";
import { parseGrammar } from "./generator";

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
