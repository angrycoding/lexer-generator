type Example = { title: string, grammar: string, input: string };

const examples: Example[] = [
	{
		title: 'Calculator',
		grammar: String.raw`digit := \d
number := {digit}+(\.{digit}+)?
name := [a-z_]\w*
operator := [+*/=()\-]
space := \s+`,
		input: 'total = (12.5 + tax) * 3 - x1 / 2'
	},
	{
		title: 'JSON',
		grammar: String.raw`string := "([^"\\]|\\.)*"
number := -?\d+(\.\d+)?([eE][+\-]?\d+)?
literal := true|false|null
punctuation := [{}\[\],:]
space := \s+`,
		input: `{
  "name": "Ada \\"the first\\" Lovelace",
  "born": 1815,
  "ratio": -1.5e3,
  "tags": ["math", true, null]
}`
	},
	{
		title: 'Small language',
		grammar: String.raw`keyword := if|else|while|return|let
id := [a-zA-Z_$][\w$]*
number := \d+(\.\d+)?
string := '[^'\n]*'
comment := //[^\n]*
operator := [+*/%<>=!\-]|==|!=|<=|>=|=>
bracket := [(){};,]
space := \s+`,
		input: `// keywords also match "id"
let count = 0;
while (count <= 10) {
  if (count == 3) return 'three';
  count = count + 1;
}`
	},
	{
		title: 'Log lines',
		grammar: String.raw`date := \d{4}-\d{2}-\d{2}
time := \d{2}:\d{2}:\d{2}
level := INFO|WARN|ERROR
ip := \d{1,3}(\.\d{1,3}){3}
word := [a-zA-Z]+
number := \d+
space := [\x20\t]+
newline := [\r\n]+`,
		input: `2025-03-17 09:15:02 INFO request from 10.0.0.12
2025-03-17 09:15:04 ERROR timeout after 3000 ms`
	}
];

export default examples;
