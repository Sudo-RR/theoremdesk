// Local-only phase-4 smoke test. Usage: node refinement_local.js <out> <resources>
// Real bundled inference and LaTeX, with a small synthetic physics draft.
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const [out, resources] = process.argv.slice(2).map((p) => path.resolve(p));
const { findLocalAi, LlamaServer } = require(path.join(out, 'llm'));
const { dataDirectory } = require(path.join(out, 'tools'));
const { createAgentTools } = require(path.join(out, 'agentTools'));
const { refineDraft } = require(path.join(out, 'draft/refinement'));
const { retainsAuthorText } = require(path.join(out, 'draft/authorText'));

async function main() {
	const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'td-review-local-'));
	console.error(`Results: ${scratch}`);
	const ai = findLocalAi(path.join(resources, 'tools'), process.platform, dataDirectory(process.platform, process.env, os.homedir()));
	assert.ok(ai, 'Bundled local AI must be available');
	const texBin = path.join(resources, 'tools', 'tinytex', 'bin', process.platform === 'win32' ? 'windows' : 'x86_64-linux');
	const protectedText = ['The oscillator is studied here without damping or external forcing.'];
	const source = String.raw`\documentclass{article}
\usepackage{amsmath,amsthm}
\newtheorem{proposition}{Proposition}
\begin{document}
\begin{abstract}
We compute the period of the harmonic oscillator symbolically.
\end{abstract}
\section{Introduction}\label{sec:introduction}
The oscillator is studied here without damping or external forcing.

Oscillations matter. We use the linear equation of motion.
\section{Period}\label{sec:period}
For positive mass $m$ and stiffness $k$, the equation is $m\ddot{x}+kx=0$.
Substitution of $x(t)=A\cos(\omega t+\phi)$ gives $\omega^2=k/m$.
\begin{proposition}\label{prop:period}
The period is $T=2\pi\sqrt{m/k}$.
\end{proposition}
This is a symbolic calculation, not a Lean proof.
\section{Conclusion}\label{sec:conclusion}
We computed the period.
\end{document}
`;
	const ctx = {
		outline: { title: 'The harmonic oscillator period', summary: 'Compute the undamped linear oscillator period by substituting a sinusoidal solution.', results: [{ label: 'prop:period', kind: 'proposition', statement: 'For m>0 and k>0, substitution of x(t)=A cos(omega t+phi) into m x\u0308+kx=0 gives omega^2=k/m and T=2 pi sqrt(m/k).', evidence: 'computed', materials: ['R1'], lean_name: '' }], sections: ['Introduction', 'Period', 'Conclusion'].map((title) => ({ title, uses: ['R1'], points: [], purpose: '', subsections: [] })) },
		materials: { version: 1, root: scratch, items: [{ id: 'R1', kind: 'result', source: 'symbolic calculation', title: 'Sinusoidal substitution', text: 'm>0, k>0; x(t)=A cos(omega t+phi); omega^2=k/m; T=2 pi sqrt(m/k). There are no numerical experiments and no Lean formalisation.' }], notes: [] },
		citations: [], written: new Map(),
	};
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 15 * 60_000);
	let server;
	const started = Date.now();
	try {
		server = await LlamaServer.start(ai.server, 'chat', ai.chat, { contextTokens: 16384 });
		const tool = createAgentTools({ root: scratch, python: '', sources: [], texBin }).find((t) => t.name === 'compile_latex');
		const compile = async (text) => {
			fs.writeFileSync(path.join(scratch, 'main.tex'), text);
			for (const ext of ['aux', 'log', 'pdf']) { fs.rmSync(path.join(scratch, `main.${ext}`), { force: true }); }
			return tool.run({ path: 'main.tex' }, controller.signal);
		};
		const result = await refineDraft(server.client(), ctx, source, compile, {
			protectedText, signal: controller.signal,
			onProgress: (message) => console.error(`${Math.round((Date.now() - started) / 1000)} s: ${message}`),
			onCheckpoint: (state) => fs.writeFileSync(path.join(scratch, 'review.json'), JSON.stringify(state, null, 1)),
		});
		assert.ok(result.complete && result.rounds.length <= 3);
		assert.ok(retainsAuthorText(result.text, protectedText));
		assert.match(result.compileReport, /^Compiled /);
		fs.writeFileSync(path.join(scratch, 'reviewed.tex'), result.text);
		console.log(JSON.stringify({ ok: true, seconds: Math.round((Date.now() - started) / 1000), backend: server.backend(), rounds: result.rounds.map((r) => ({ round: r.round, accepted: r.accepted, reason: r.reason })), initialScores: result.initialReview.scores, finalScores: result.review.scores, results: scratch }, null, 1));
	} finally { clearTimeout(timer); server?.stop(); }
}
main().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
