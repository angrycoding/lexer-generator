import { useEffect, useMemo, useRef, useState } from "react";
import { Graph, layout } from "@dagrejs/dagre";
import { Automaton, createAutomaton, describeCharacter, describeRanges, walk } from "./automaton";

const MAX_DRAWN_STATES = 30;
const MAX_LABEL_LENGTH = 22;
const RADIUS = 20;
const LOOP_HEIGHT = 26;
const LABEL_HEIGHT = 20;

type Point = { x: number, y: number };

// Smooth line through the points given by the layout
const createPath = (points: Point[]) => {
	const [ start, ...rest ] = points;
	let path = `M${start.x},${start.y}`;
	rest.forEach((point, index) => {
		const next = rest[index + 1];
		if (!next) path += `L${point.x},${point.y}`;
		else path += `Q${point.x},${point.y} ${(point.x + next.x) / 2},${(point.y + next.y) / 2}`;
	});
	return path;
}

// Point of the circle in the direction of the other point
const onCircle = (center: Point, { x, y }: Point, gap: number): Point => {
	const distance = Math.hypot(x - center.x, y - center.y) || 1;
	const ratio = (RADIUS + gap) / distance;
	return { x: center.x + (x - center.x) * ratio, y: center.y + (y - center.y) * ratio };
}

const createLabel = (ranges: Parameters<typeof describeRanges>[0]) => {
	const title = describeRanges(ranges);
	const label = title.length > MAX_LABEL_LENGTH ? title.slice(0, MAX_LABEL_LENGTH - 1) + '…' : title;
	return { title, label, labelWidth: label.length * 8 + 12 };
}

const createDrawing = ({ accepting, edges }: Automaton) => {
	const labels = edges.map(({ ranges }) => createLabel(ranges));
	const graph = new Graph();
	graph.setGraph({ rankdir: 'LR', nodesep: 20, ranksep: 28, edgesep: 16, marginx: 12, marginy: 12 });

	accepting.forEach((_, state) => {
		// arrows to the same circle are drawn above it, the layout only leaves room for them
		const loop = edges.findIndex(({ from, to }) => from === state && to === state);
		graph.setNode(String(state), loop < 0
			? { width: RADIUS * 2, height: RADIUS * 2 }
			: { width: Math.max(RADIUS * 2, labels[loop].labelWidth), height: (RADIUS + LOOP_HEIGHT + LABEL_HEIGHT / 2) * 2 });
	});

	edges.forEach(({ from, to }, index) => {
		if (from === to) return;
		graph.setEdge(String(from), String(to), { width: labels[index].labelWidth + 16, height: LABEL_HEIGHT, labelpos: 'c' });
	});

	layout(graph);

	const { width = 0 } = graph.graph() as { width?: number };
	const states = accepting.map((isAccepting, state) => {
		const { x, y } = graph.node(String(state)) as Point;
		return { x, y, isAccepting };
	});

	// the drawing is lower than the layout: nothing is drawn below circles with loops
	const ys = states.flatMap(({ y }) => [y - RADIUS, y + RADIUS]);

	const lines = edges.map(({ from, to }, index) => {
		const start = states[from];
		const end = states[to];
		if (from === to) {
			const { x, y } = start;
			const top = y - RADIUS - LOOP_HEIGHT;
			ys.push(top - LABEL_HEIGHT / 2);
			const left = onCircle(start, { x: x - 10, y: y - 20 }, 0);
			const right = onCircle(start, { x: x + 10, y: y - 20 }, 2);
			return {
				from, to, ...labels[index], x, y: top,
				path: `M${left.x},${left.y}C${x - 28},${top - 6} ${x + 28},${top - 6} ${right.x},${right.y}`
			};
		}
		const edge = graph.edge(String(from), String(to)) as unknown as Point & { points: Point[] };
		// the layout ends arrows at the borders of rectangles, but these are circles
		const points = edge.points.slice(1, -1);
		ys.push(edge.y - LABEL_HEIGHT / 2, edge.y + LABEL_HEIGHT / 2, ...points.map(({ y }) => y));
		return {
			from, to, ...labels[index], x: edge.x, y: edge.y,
			path: createPath([onCircle(start, points[0], 0), ...points, onCircle(end, points[points.length - 1], 2)])
		};
	});

	const top = Math.min(...ys) - 4;
	return { width, top, height: Math.max(...ys) + 4 - top, states, edges: lines };
}

const Diagram = ({ automaton, state, previous }: { automaton: Automaton, state: number, previous?: number }) => {
	const { width, top, height, states, edges } = useMemo(() => createDrawing(automaton), [automaton]);
	const start = states[0];
	// room for the arrow that points to the start
	const left = 40;
	const container = useRef<HTMLDivElement>(null);
	const activeX = states[state].x + left;

	// wide drawings follow the current circle
	useEffect(() => {
		const element = container.current;
		if (element) element.scrollLeft = activeX - element.clientWidth / 2;
	}, [activeX]);

	const isActive = (edge: { from: number, to: number }) => edge.from === previous && edge.to === state;
	return <div ref={container} className="diagram" tabIndex={0} role="group" aria-label="Automaton of the rule">
		<svg
			width={width + left}
			height={height}
			viewBox={`${-left} ${top} ${width + left} ${height}`}
			role="img"
			aria-label={edges.map(({ from, to, title }) => `${from} to ${to} on ${title}`).join('; ')}
		>
			<defs>
				{['arrow', 'arrowActive'].map(id => (
					<marker key={id} id={id} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
						<path d="M0,0L8,4L0,8z" />
					</marker>
				))}
			</defs>
			<path className="edge" d={`M${start.x - RADIUS - 32},${start.y}H${start.x - RADIUS - 2}`} markerEnd="url(#arrow)" />
			{edges.map(edge => (
				<path
					key={`${edge.from} ${edge.to}`}
					className={isActive(edge) ? 'edge active' : 'edge'}
					d={edge.path}
					markerEnd={isActive(edge) ? 'url(#arrowActive)' : 'url(#arrow)'}
				/>
			))}
			{states.map(({ x, y, isAccepting }, index) => (
				<g key={index} className={index === state ? 'state active' : 'state'}>
					<circle cx={x} cy={y} r={RADIUS} />
					{isAccepting && <circle cx={x} cy={y} r={RADIUS - 4} />}
					<text x={x} y={y}>{index}</text>
				</g>
			))}
			{edges.map(edge => (
				<g key={`${edge.from} ${edge.to}`} className={isActive(edge) ? 'edgeLabel active' : 'edgeLabel'}>
					<title>{edge.title}</title>
					<rect
						x={edge.x - edge.labelWidth / 2}
						y={edge.y - LABEL_HEIGHT / 2}
						width={edge.labelWidth}
						height={LABEL_HEIGHT}
						rx="4"
					/>
					<text x={edge.x} y={edge.y}>{edge.label}</text>
				</g>
			))}
		</svg>
	</div>;
}

const Walk = ({ automaton, initialText }: { automaton: Automaton, initialText: string }) => {

	const [ text, setText ] = useState(initialText);
	const [ position, setPosition ] = useState(0);

	const { path, matched } = useMemo(() => walk(automaton, text), [automaton, text]);

	// one more step at the end: to see what the lexer decides
	const lastPosition = path.length;
	const step = Math.min(position, lastPosition);
	const isFinished = step === lastPosition;
	const read = Math.min(step, path.length - 1);
	const state = path[read];

	const quote = (value: string) => `“${Array.from(value, describeCharacter).join('')}”`;

	const describeStep = () => {
		if (isFinished) {
			const reason = read < text.length ? `No arrow for ${quote(text[read])} here.` : 'The text is over.';
			if (!matched) return `${reason} The rule does not match.`;
			return `${reason} The token is ${quote(text.slice(0, matched))}${matched < read ? ', the last place where it could end' : ''}.`;
		}
		if (!read) return `Start in circle 0. Next character: ${text ? quote(text[0]) : 'none'}.`;
		return `Read ${quote(text[read - 1])}, now in circle ${state}. ${automaton.accepting[state] ? 'A token can end here.' : 'A token cannot end here yet.'}`;
	}

	return <>
		<Diagram automaton={automaton} state={state} previous={!isFinished && read ? path[read - 1] : undefined} />
		<div className="walk">
			<label htmlFor="walkText">Text to follow</label>
			<input
				id="walkText"
				spellCheck={false}
				autoCapitalize="off"
				autoComplete="off"
				value={text}
				onChange={e => {
					setText(e.target.value);
					setPosition(0);
				}}
			/>
			<button disabled={!step} onClick={() => setPosition(0)}>Restart</button>
			<button disabled={!step} onClick={() => setPosition(step - 1)}>Back</button>
			<button className="primary" disabled={isFinished} onClick={() => setPosition(step + 1)}>Step</button>
		</div>
		<div className="characters" aria-hidden="true">
			{text.split('').map((character, index) => {
				const classes = [];
				if (isFinished ? index < matched : index < read) classes.push('read');
				if (index === read && !isFinished) classes.push('next');
				return <span key={index} className={classes.join(' ')}>{describeCharacter(character)}</span>;
			})}
		</div>
		<p className="status" role="status">{describeStep()}</p>
	</>;
}

type Props = {
	grammar: string,
	names: string[],
	// text of some token of the rule, if there is one
	getSample: (name: string) => string
};

const AutomatonView = ({ grammar, names, getSample }: Props) => {

	const [ selected, setSelected ] = useState('');

	// a rule with a few circles is a better start than a single arrow
	const name = useMemo(() => {
		if (names.includes(selected)) return selected;
		return names.find(x => (createAutomaton(grammar, x).automaton?.accepting.length || 0) > 2) || names[0];
	}, [grammar, names, selected]);

	const { automaton, error } = useMemo(() => createAutomaton(grammar, name), [grammar, name]);

	const count = automaton ? automaton.accepting.length : 0;

	return <section>
		<div className="codeHeader">
			<h2>How a rule works</h2>
			<div className="actions">
				<label htmlFor="rule">Rule</label>
				<select id="rule" value={name} onChange={e => setSelected(e.target.value)}>
					{names.map(x => <option key={x}>{x}</option>)}
				</select>
			</div>
		</div>
		<p className="hint">
			The lexer moves along one arrow per character. A token can end in a double circle, and the longest one wins.
		</p>
		{automaton && count <= MAX_DRAWN_STATES
			? <Walk key={`${name} ${grammar}`} automaton={automaton} initialText={getSample(name)} />
			: <p className="empty">This rule is too big to draw: {automaton ? `${count} states` : error}.</p>}
	</section>;
}

export default AutomatonView;
