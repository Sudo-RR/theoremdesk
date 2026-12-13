// Tests Draft the Paper's figures: the manuscript's own figures read and
// kept, the outline's figures matched to them or made by a script, each
// placed in its section by TheoremDesk, and the script and caption checks.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const F = require('../out/draft/figures');
const S = require('../out/draft/sections');

const template = fs.readFileSync(path.join(__dirname, '..', 'templates', 'hamiltonian', 'manuscript', 'main.tex'), 'utf8');

const materials = {
	version: 1,
	root: '/p',
	manuscript: { file: 'manuscript/main.tex', sections: [] },
	items: [
		{ id: 'B1', kind: 'brief', source: 'README.md', title: 'Brief', text: 'Oscillator and pendulum.' },
		{ id: 'R1', kind: 'result', source: 'notebooks/01_oscillator.ipynb', title: 'Oscillator', text: 'max energy drift 2.2e-12; m = k = 1' },
		{ id: 'R2', kind: 'result', source: 'notebooks/02_pendulum.ipynb', title: 'Pendulum', text: 'T = 4 sqrt(L/g) K(sin^2(theta0/2)); relative difference 3.1e-10; L = g = 1' },
	],
	notes: [],
};
const outline = {
	title: 'Two Hamiltonian systems',
	summary: 'Oscillator and pendulum.',
	sections: [
		{ title: 'Introduction', purpose: '', points: [], uses: ['B1'], subsections: [] },
		{ title: 'The harmonic oscillator', purpose: '', points: [], uses: ['R1'], subsections: [] },
		{ title: 'The nonlinear pendulum', purpose: '', points: [], uses: ['R2'], subsections: [] },
		{ title: 'Conclusion', purpose: '', points: [], uses: [], subsections: [] },
	],
	results: [{ label: 'res:period', kind: 'result', statement: 'Agrees to 3.1e-10.', evidence: 'numerical', materials: ['R2'], lean_name: '' }],
	literature: { introduction: { hook: '', gap: '', queries: [] }, related_work: [], named_works: [] },
	figures: [
		{ figure_id: 'fig_period_vs_amplitude', objective: 'Pendulum period against amplitude, relative to the small-angle period.', materials: ['R2'] },
		{ figure_id: 'fig_pendulum_phase', objective: 'Phase portrait of the pendulum.', materials: ['R2'] },
	],
};

test("the manuscript's figures: environments kept verbatim, linked to their notebooks", () => {
	const figs = F.manuscriptFigures(template, materials);
	assert.deepEqual(figs.map((f) => [f.label, f.file, f.materials.join()]), [
		['fig:oscillator', 'figures/oscillator_phase.pdf', 'R1'],
		['fig:pendulum', 'figures/pendulum_period.pdf', 'R2'],
	]);
	assert.match(figs[1].caption, /^Pendulum period against amplitude/);
	assert.match(figs[1].env, /^\\begin\{figure\}\[ht\][\s\S]*\\generatedfigure\{figures\/pendulum_period\.pdf\}\{notebooks\/02_pendulum\.ipynb\}[\s\S]*\\end\{figure\}$/);
	// As gathered from the real project: the notebooks' results are the files they generate,
	// linked to a notebook by the manuscript's \generated{file}{notebook}, or by the notebook naming the file.
	const gathered = { ...materials, items: [
		{ id: 'R1', kind: 'result', source: 'manuscript/generated/oscillator_drift.tex', title: '', text: '' },
		{ id: 'R2', kind: 'result', source: 'manuscript/generated/oscillator_eom.tex', title: '', text: '' },
		{ id: 'R3', kind: 'result', source: 'manuscript/generated/pendulum_eom.tex', title: '', text: '' },
		{ id: 'R4', kind: 'result', source: 'manuscript/generated/pendulum_period_check.tex', title: '', text: '' },
		{ id: 'R5', kind: 'result', source: 'manuscript/generated/pendulum_extra.tex', title: '', text: '' },
		{ id: 'P1', kind: 'paper', source: 'manuscript/references.bib', title: '', text: '' },
	] };
	const real = F.manuscriptFigures(template, gathered, undefined, (nb, src) => nb.includes('02_pendulum') && src.endsWith('pendulum_extra.tex'));
	assert.deepEqual(real.map((f) => [f.label, f.materials.join()]), [['fig:oscillator', 'R1,R2'], ['fig:pendulum', 'R3,R4,R5']]);
	// Commented out: ignored. No label: one is added. A graphic found by its file name.
	const other = '% \\begin{figure}\\includegraphics{a.pdf}\\end{figure}\n\\begin{figure}\n\\includegraphics[width=3cm]{plots/energy_drift.png}\n\\caption{Drift.}\n\\end{figure}';
	const g = F.manuscriptFigures(other, materials, (file) => (file.includes('energy_drift') ? 'notebooks/01_oscillator.ipynb' : undefined));
	assert.equal(g.length, 1);
	assert.equal(g[0].label, 'fig:energy_drift');
	assert.match(g[0].env, /\\label\{fig:energy_drift\}\n\\end\{figure\}$/);
	assert.deepEqual(g[0].materials, ['R1']);
});

test("the outline's figures: matched to the manuscript's by material and caption, else made", () => {
	const plan = F.planFigures(outline, F.manuscriptFigures(template, materials));
	assert.deepEqual(plan.toMake.map((f) => f.figure_id), ['fig_pendulum_phase']);
	assert.ok(plan.notes.some((n) => /fig_period_vs_amplitude is the manuscript's fig:pendulum/.test(n)));
	// Every manuscript figure is kept, in the section that uses its material.
	assert.deepEqual(plan.figures.map((f) => [f.label, f.section]), [['fig:oscillator', 1], ['fig:pendulum', 2]]);
	// Never the introduction or conclusion.
	assert.equal(F.figureSection(outline, ['B1']), 1);
});

test('placing figures: after the paragraph that refers to it, else at the end; never the model\'s own', () => {
	const [osc, pen] = F.planFigures(outline, F.manuscriptFigures(template, materials)).figures;
	const figures = [osc, pen];
	const tex = '\\section{The nonlinear pendulum}\nFirst.\n\nThe period (Figure~\\ref{fig:pendulum}) grows.\n\nLast.\n\\begin{figure}\\includegraphics{made_up.png}\\caption{X}\\end{figure}';
	const p = F.placeFigures(tex, figures, 2);
	assert.match(p.tex, /grows\.\n\n\\begin\{figure\}\[ht\][\s\S]*pendulum_period\.pdf[\s\S]*\\end\{figure\}\n\nLast\./);
	assert.doesNotMatch(p.tex, /made_up/);
	assert.ok(p.changes.some((c) => /Removed a figure the model wrote/.test(c)));
	// Idempotent, and a copy of a known figure is replaced by TheoremDesk's.
	assert.equal(F.placeFigures(p.tex, figures, 2).tex, p.tex);
	const copy = F.placeFigures('\\section{The nonlinear pendulum}\n\\begin{figure}\\includegraphics{wrong.pdf}\\caption{P}\\label{fig:pendulum}\\end{figure}', figures, 2);
	assert.doesNotMatch(copy.tex, /wrong\.pdf/);
	assert.match(copy.tex, /pendulum_period\.pdf/);
	// Not referred to: at the end, with a note. Another section's figure: removed.
	const end = F.placeFigures('\\section{The harmonic oscillator}\nText.\n\\begin{figure}\\caption{P}\\label{fig:pendulum}\\end{figure}', figures, 1);
	assert.match(end.tex, /Text\.\n\n\\begin\{figure\}\[ht\][\s\S]*oscillator_phase\.pdf[\s\S]*\\end\{figure\}$/);
	assert.ok(end.changes.some((c) => /fig:oscillator is placed at the end/.test(c)));
	assert.ok(end.changes.some((c) => /Removed a copy of fig:pendulum/.test(c)));
	// Through the section checks: placed last, and the template's file names keep their underscores.
	const ctx = { outline, materials, citations: [], written: new Map(), figures };
	const checked = S.checkSection('\\section{The harmonic oscillator}\nSee Figure~\\ref{fig:oscillator}.', ctx, 1);
	assert.match(checked.tex, /\\generatedfigure\{figures\/oscillator_phase\.pdf\}\{notebooks\/01_oscillator\.ipynb\}/);
	assert.equal(S.checkSection(checked.tex, ctx, 1).tex, checked.tex);
	assert.equal(S.escapeTextUnderscores('\\generatedfigure{a_b.pdf}{n_1.ipynb} x_y'), '\\generatedfigure{a_b.pdf}{n_1.ipynb} x\\_y');
	// The prompt says which figures are here and which elsewhere.
	const prompt = S.sectionMessages(ctx, 2).at(-1).content;
	assert.match(prompt, /places these figures in this section[^\n]*\n- fig:pendulum: Pendulum period/);
	assert.match(prompt, /Figures in other sections[^\n]*\n- fig:oscillator:/);
});

test('figure scripts: the prompt, the reply, the checks and what runs', () => {
	const msgs = F.figureMessages(outline, materials, outline.figures[1]);
	assert.match(msgs[0].content, /Never invent data points/);
	assert.match(msgs[1].content, /Phase portrait of the pendulum[\s\S]*R2: Pendulum[\s\S]*res:period/);
	const reply = 'Here:\n```python\nimport numpy as np\nimport matplotlib.pyplot as plt\nx = np.linspace(0, 3.1, 200)\nplt.figure(figsize=(6, 4))\nplt.plot(x, np.sin(x) * 7.77, lw=1.5, alpha=0.8)\nplt.savefig(OUT, bbox_inches="tight")\nplt.show()\n```\nCaption: **The phase portrait for $L = g = 1$, with 5% error.**';
	const { code, caption } = F.extractFigure(reply);
	assert.match(code, /^import numpy/);
	assert.equal(caption, 'The phase portrait for $L = g = 1$, with 5% error.');
	const check = F.checkFigureScript(code, F.figureNumbers(outline, materials, outline.figures[1]));
	assert.deepEqual(check.warnings, []);
	// 7.77 and 3.1 aren't in the materials as given (3.1 is: 3.1e-10 isn't 3.1); style numbers aren't data.
	assert.ok(check.notes.some((n) => /7\.77/.test(n)));
	assert.ok(!check.notes.some((n) => /1\.5|0\.8/.test(n)));
	assert.deepEqual(F.checkFigureScript('import subprocess\nopen("x", "w")', []).warnings.length, 2);
	// What the local model wrote in a live run: text positions and axis limits are layout, not data.
	const layout = F.checkFigureScript('ax.text(0.8, drift, "x")\nax.set_xlim(0.5, 1.5)\nax.set_ylim(1e-11, 1e-8)\nplt.xlim(0.3, 2.7)\nplt.savefig(OUT)\ny = 4.44', []);
	assert.match(layout.notes.join(), /Numbers not in the materials: 4\.44\./);
	assert.match(F.checkFigureScript('plt.plot([1,2])', []).notes[0], /doesn't save to OUT/);
	const runnable = F.runnableScript(code, 'C:\\m\\figures\\f.pdf');
	assert.match(runnable, /matplotlib\.use\("Agg"\)\nOUT = "C:\\\\m\\\\figures\\\\f\.pdf"/);
	assert.doesNotMatch(runnable, /plt\.show\(\)/);
	assert.match(runnable, /_mfig\.Figure\.savefig = _save_to_out/);
	// Every figure is kept, the script runs under its own name, an early exit(0) still saves, and no figure fails with a reason.
	assert.match(runnable, /_mfig\.Figure\.__init__ = _init_and_keep/);
	assert.match(runnable, /_code = compile\(".*", "figure_script\.py", "exec"\)/);
	assert.match(runnable, /except SystemExit as _e:\n {4}if _e\.code not in \(None, 0\):\n {8}raise/);
	assert.match(runnable, /_save_to_out\(_drawn\[-1\], bbox_inches="tight"\)/);
	assert.ok(runnable.includes(`print(${JSON.stringify(F.NO_FIGURE)})\n        raise SystemExit(1)`));
	// The code is one Python string: quotes, backslashes and newlines survive.
	const tricky = 'plt.xlabel(r"$\\theta_0$")\nprint("a \\"b\\"")';
	assert.ok(F.runnableScript(tricky, 'o.pdf').includes(JSON.stringify(tricky)));
	// Captions: % and _ escaped, numbers and Lean claims noted (not commented: that would break the caption).
	const c = F.checkCaption('Figure 2: The drift_rate for 9.9 cases, 5% off, verified in Lean.', [5], false);
	assert.equal(c.caption, 'The drift\\_rate for 9.9 cases, 5\\% off, verified in Lean.');
	assert.ok(c.notes.some((n) => /9\.9/.test(n)));
	assert.ok(c.notes.some((n) => /Lean/.test(n)));
});

test('an unclosed figure fence separates trailing captions without cutting Python strings', () => {
	const script = '# The pendulum\'s supplied series\nplt.plot([0, 1])\nplt.savefig(OUT)';
	const parsed = F.extractFigure('```python\r\n' + script.replace(/\n/g, '\r\n') + '\r\n\r\nCaption: The pendulum\'s period.\r\n');
	assert.equal(parsed.code, script);
	assert.equal(parsed.caption, "The pendulum's period.");
	const closed = F.extractFigure('```python\nlabel = """\nCaption: literal text\n"""\n```\nCaption: Actual metadata.');
	assert.ok(closed.code.includes('Caption: literal text'));
	assert.equal(closed.caption, 'Actual metadata.');
	for (const literal of ['label = """\nCaption: literal text', 'label = """\nCaption: literal text"""', "label = 'unfinished\nCaption: literal text"]) {
		const kept = F.extractFigure('```python\n' + literal);
		assert.equal(kept.code, literal);
		assert.equal(kept.caption, '');
	}
});

test('runtime plot review notes are bounded and deduplicated', () => {
	assert.deepEqual(F.figureRuntimeNotes('Exit 0\r\nTheoremDesk figure review: Missing values.\r\nTheoremDesk figure review: Missing values.\r\nOther output\n'), ['Missing values.']);
	assert.equal(F.figureRuntimeNotes(Array.from({ length: 8 }, (_, i) => `TheoremDesk figure review: Note ${i}`).join('\n')).length, 5);
});

test('writing a script with a model, and fixing it from its error', async () => {
	const calls = [];
	const model = { model: 'fake', async chat(messages) { calls.push(messages); return { content: '```python\nplt.plot([0, 1])\nplt.savefig(OUT)\n```\nCaption: A line.', finishReason: 'stop' }; } };
	const s = await F.writeFigureScript(model, outline, materials, outline.figures[1]);
	assert.equal(s.caption, 'A line.');
	assert.equal(s.code, 'plt.plot([0, 1])\nplt.savefig(OUT)');
	await F.writeFigureScript(model, outline, materials, outline.figures[1], { code: 'bad()', error: 'NameError: bad' });
	assert.match(calls[1].at(-1).content, /Running it failed:\n\nNameError: bad/);
	assert.equal(calls[1].at(-2).role, 'assistant');
	// A script stopped for taking too long is told to compute less, not to fix an error.
	await F.writeFigureScript(model, outline, materials, outline.figures[1], { code: 'slow()', error: '\n[stopped after 120 s]' });
	assert.match(calls[2].at(-1).content, /stopped after 2 minutes[^\n]*closed-form formula/);
	assert.match(F.figureMessages(outline, materials, outline.figures[1])[0].content, /finish in a few seconds/);
	const fig = F.generatedFigure(outline, s, 'figures/fig_pendulum_phase.pdf', '.theoremdesk/draft/figures/fig_pendulum_phase.py', 'A line.');
	assert.equal(fig.label, 'fig:pendulum_phase');
	assert.equal(fig.section, 2);
	assert.equal(fig.env, '\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=0.7\\linewidth]{figures/fig_pendulum_phase.pdf}\n  \\caption{A line.}\n  \\label{fig:pendulum_phase}\n\\end{figure}');
	assert.match(F.figuresMarkdown('T', [fig], outline, ['n'], new Map([[fig.id, ['check']]])), /## fig:pendulum_phase — made by TheoremDesk[\s\S]*Section: The nonlinear pendulum[\s\S]*- check[\s\S]*## Notes\n\n- n/);
});

test('assembly: graphicx added when the figures need it', () => {
	const main = '\\documentclass{article}\n\\begin{document}\n\\section{A}\nOld.\n\\end{document}\n';
	const a = S.assembleManuscript(main, [{ index: 0, tex: '\\section{A}\n\\begin{figure}\\includegraphics{f.pdf}\\end{figure}' }]);
	assert.match(a.text, /\\usepackage\{graphicx\}\n/);
	assert.ok(a.notes.some((n) => /graphicx/.test(n)));
	const has = S.assembleManuscript(main.replace('\\begin{document}', '\\usepackage[final]{graphicx}\n\\begin{document}'), [{ index: 0, tex: '\\section{A}\n\\includegraphics{f.pdf}' }]);
	assert.equal(has.text.match(/graphicx/g).length, 1);
});
