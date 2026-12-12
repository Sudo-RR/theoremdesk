// Local-model regression for B7; real compilation through TheoremDesk's tool.
const fs = require('fs'), os = require('os'), path = require('path');
const assert = require('node:assert/strict');
const [out, resources] = process.argv.slice(2).map((p) => path.resolve(p));
const { LlamaServer, findLocalAi } = require(path.join(out, 'llm'));
const { dataDirectory } = require(path.join(out, 'tools'));
const { writeSection, thinConclusion, claimsLean } = require(path.join(out, 'draft/sections'));
const { createAgentTools } = require(path.join(out, 'agentTools'));
async function main() {
	const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'td-conclusion-'));
	console.error(`Results: ${scratch}`);
	const results = [
		{ label: 'prop:period', kind: 'proposition', statement: 'The nonlinear pendulum period is T = 4 sqrt(L/g) K(k).', evidence: 'computed', materials: ['R1'], lean_name: '' },
		{ label: 'conj:energy', kind: 'conjecture', statement: 'Energy is conserved in the pendulum model.', evidence: 'conjectured', materials: ['R1'], lean_name: '' },
	];
	const sections = ['Introduction', 'Period', 'Conclusion'].map((title) => ({ title, purpose: title === 'Conclusion' ? 'Synthesise the supported findings, scope and open question.' : 'Explain the model.', points: ['Describe the symbolic period and the unresolved energy statement.'], uses: ['R1'], subsections: [] }));
	const ctx = {
		outline: { title: 'The nonlinear pendulum period', summary: 'The period is computed symbolically as an elliptic integral. Energy conservation remains conjectured in this manuscript.', results, sections },
		materials: { version: 1, root: scratch, items: [{ id: 'R1', kind: 'result', title: 'Pendulum calculation', source: 'symbolic calculation', text: 'For the undamped simple pendulum, T = 4 sqrt(L/g) K(k). The calculation concerns periodic librations, not complete rotations. This manuscript has no Lean proof. The energy-conservation statement is a conjecture here. No numerical values or experiments are supplied.' }], notes: [] },
		citations: [], written: new Map([[0, '\\section{Introduction}\\label{sec:introduction}\nWe study the undamped simple pendulum.'], [1, '\\section{Period}\\label{sec:period}\n\\begin{equation}\\label{prop:period}T=4\\sqrt{L/g}K(k).\\end{equation}\n\\paragraph{Conjecture}\\label{conj:energy}Energy is conserved; this remains a conjecture here.']]),
	};
	const ai = findLocalAi(path.join(resources, 'tools'), process.platform, dataDirectory(process.platform, process.env, os.homedir()));
	assert.ok(ai);
	let server;
	const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 10 * 60_000), started = Date.now();
	try {
		server = await LlamaServer.start(ai.server, 'chat', ai.chat, { contextTokens: 16384 });
		const written = await writeSection(server.client(), ctx, 2, abort.signal);
		fs.writeFileSync(path.join(scratch, 'conclusion.tex'), written.tex);
		assert.equal(thinConclusion(written.tex, ctx.outline, 2), false, 'Conclusion is still too short');
		assert.equal(claimsLean(written.tex), false, 'Conclusion made a false Lean claim');
		const text = '\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n' + [...ctx.written.values(), written.tex].join('\n\n') + '\n\\end{document}\n';
		fs.writeFileSync(path.join(scratch, 'main.tex'), text);
		const texBin = path.join(resources, 'tools', 'tinytex', 'bin', process.platform === 'win32' ? 'windows' : 'x86_64-linux');
		const tool = createAgentTools({ root: scratch, texBin, python: '', sources: [] }).find((t) => t.name === 'compile_latex');
		const compiled = await tool.run({ path: 'main.tex' }, abort.signal);
		assert.match(compiled, /^Compiled /);
		console.log(JSON.stringify({ ok: true, seconds: Math.round((Date.now() - started) / 1000), words: (written.tex.match(/\b[a-zA-Z][a-zA-Z'-]*\b/g) ?? []).length, changes: written.changes, compiled, results: scratch }, null, 1));
	} finally { clearTimeout(timer); server?.stop(); }
}
main().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
