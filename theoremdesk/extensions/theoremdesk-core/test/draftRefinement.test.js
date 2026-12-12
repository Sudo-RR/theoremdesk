const assert = require('node:assert/strict');
const test = require('node:test');
const R = require('../out/draft/refinement');
const A = require('../out/draft/authorText');
const S = require('../out/draft/sections');

const source = String.raw`\documentclass{article}
\usepackage{graphicx}
\begin{document}
\title{Pendulum}
\maketitle
\begin{abstract}
We compute the period.
\end{abstract}
\section{Introduction}\label{sec:intro}
The period follows from quadrature.

Author paragraph: keep my exact words.
\generated{generated/period.tex}{notebooks/period.ipynb}

\section{Conclusion}\label{sec:conclusion}
We compute the period symbolically.
\bibliography{references}
\end{document}
`;
const protectedText = ['Author paragraph: keep my exact words.\n\\generated{generated/period.tex}{notebooks/period.ipynb}'];
const ctx = {
	outline: { title: 'Pendulum', summary: 'A symbolic period calculation.', results: [{ label: 'prop:period', statement: 'The period follows from quadrature.', evidence: 'computed', materials: ['R1'] }], sections: [{ title: 'Introduction', uses: ['R1'], purpose: '', points: [], subsections: [] }] },
	materials: { version: 1, root: '/p', items: [{ id: 'R1', kind: 'result', title: 'Period', text: 'T = 4 K(k).' }] },
	citations: [], written: new Map(),
};
const review = (overall = 5, overrides = {}) => ({ scores: { ...Object.fromEntries(R.REVIEW_AXES.map((k) => [k, 5])), overall, ...overrides }, summary: 'Grounded but terse.', weaknesses: ['Explain quadrature.'], revisions: ['Clarify the first paragraph.'] });
const plan = (before = 'The period follows from quadrature.', after = 'The period is computed by quadrature.') => ({ summary: 'Clarify the method.', edits: [{ before, after, reason: 'Make the computation explicit.' }] });
function model(replies) {
	return { model: 'fake', calls: [], async chat(messages, options) {
		this.calls.push({ messages, options });
		assert.ok(replies.length, 'unexpected model call');
		const reply = replies.shift();
		if (reply instanceof Error) { throw reply; }
		return { content: typeof reply === 'string' ? reply : JSON.stringify(reply), toolCalls: [], finishReason: 'stop' };
	} };
}
const compile = async () => 'Compiled manuscript/main.pdf.';

test('reviews require every finite 0–10 score and bounded actionable feedback', () => {
	assert.deepEqual(R.validateReview(review()), review());
	for (const bad of [NaN, Infinity, -1, 11, '8', undefined]) {
		assert.throws(() => R.validateReview(review(5, { soundness: bad })), /soundness/);
	}
	assert.throws(() => R.validatePlan({ summary: '', edits: [{ before: '', after: '', reason: '' }] }), /nonempty/);
});

test('acceptance is overall first; a tie needs positive net sub-score gain, excluding confidence', () => {
	assert.equal(R.scoreImproves(review(), review(6, { clarity: 4 })), true);
	assert.equal(R.scoreImproves(review(), review(4, { clarity: 10 })), false);
	assert.equal(R.scoreImproves(review(), review(5, { clarity: 6 })), true);
	assert.equal(R.scoreImproves(review(), review(5, { clarity: 6, quality: 4 })), false);
	assert.equal(R.scoreImproves(review(), review(5, { confidence: 10 })), false);
	assert.equal(R.scoreImproves(review(), review()), false);
});

test('exact edits reject ambiguous, missing and overlapping anchors', () => {
	assert.match(R.applyRevision(source, plan()), /computed by quadrature/);
	assert.throws(() => R.applyRevision(source, plan('period')), /exactly once/);
	assert.throws(() => R.applyRevision(source, plan('not there')), /exactly once/);
	assert.throws(() => R.applyRevision(source, { summary: '', edits: [...plan().edits, ...plan('follows from quadrature.', 'x').edits] }), /overlap/);
});

test('evidence, author text and LaTeX structure veto a revision independently of scores', () => {
	assert.deepEqual(R.revisionProblems(source, R.applyRevision(source, plan()), ctx, protectedText), []);
	for (const [before, after, why] of [
		['keep my exact words', 'replace my words', /author text/],
		['\\documentclass{article}', '\\documentclass{book}', /preamble/],
		['\\bibliography{references}', '\\bibliography{invented}', /bibliography/],
		['sec:intro', 'sec:missing', /labels/],
		['generated/period.tex', 'generated/new.tex', /generated inputs/],
		['The period follows from quadrature.', 'The period is 98.765.', /numbers/],
		['The period follows from quadrature.', 'The period follows from quadrature~\\cite{invented}.', /citations/],
		['We compute the period.', 'We prove the period.', /abstractProofs/],
		['The period follows from quadrature.', 'The period is verified in Lean.', /lean/],
		['The period follows from quadrature.', 'Unclosed $math.', /odd number/],
	]) {
		assert.ok(R.revisionProblems(source, source.replace(before, after), ctx, protectedText).some((p) => why.test(p)), `${before} -> ${after}`);
	}
});

test('author ownership preserves generated inputs, duplicate blocks and manually edited sections', () => {
	const parts = A.manuscriptParts(source);
	assert.equal(parts.sections.length, 2);
	assert.equal(A.authorSections(source).length, 2);
	assert.equal(A.authorSections(source, source).length, 0);
	const changed = source.replace('We compute the period symbolically.', 'My revised conclusion.');
	assert.equal(A.authorSections(changed, source).length, 1);
	assert.equal(A.authorSections(source, source, [parts.sections[0].tex]).length, 1);
	assert.equal(A.authorSections(source.replace(/\n/g, '\r\n'), source, [parts.sections[0].tex]).length, 1, 'EOL conversion must not erase ownership or turn every generated section into author text');
	assert.equal(A.retainsAuthorText('a', ['a', 'a']), false);
	assert.equal(A.retainsAuthorText('aa', ['a', 'a']), true);
	assert.match(parts.sections[0].tex, /\\generated/);
	const nested = source.replace('Introduction', 'The {nonlinear} period');
	assert.equal(A.manuscriptParts(nested).sections[0].title, 'The {nonlinear} period');
	assert.equal(A.manuscriptParts(source.replace('\\section{Introduction}', '% \\section{Fake}\n\\section{Introduction}')).sections.length, 2);
});

test('author-owned sections bypass generation and automatic compile fixes', async () => {
	const m = model([]);
	const author = '\\section{Introduction}\nMy own paragraph. See~\\cref{sec:other}.\n\\generated{x.tex}{n.ipynb}';
	const c = { ...ctx, authorSections: new Map([[0, author]]) };
	const w = await S.writeSection(m, c, 0);
	assert.equal(w.tex, author);
	assert.equal(m.calls.length, 0);
	const result = await S.compileAndFix(m, c, source, [w], undefined, async (tex) => `Did not compile.\n./main.tex:${tex.split('\n').findIndex((l) => l.includes('My own paragraph')) + 1}: error`, { fileName: 'main.tex' });
	assert.equal(result.compiled, false);
	assert.ok(result.assembled.text.includes(author), 'assembly must not normalise the author\'s commands');
	assert.equal(m.calls.length, 0);
});

test('new sections refer to author headings by their actual label, never an invented one', () => {
	const c = { ...ctx, outline: { ...ctx.outline, sections: [...ctx.outline.sections, { title: 'Conclusion', purpose: '', points: [], uses: [], subsections: [] }] }, authorSections: new Map([[0, '\\section{Introduction}\\label{sec:my-intro}\nMy words.']]) };
	assert.equal(S.sectionLabels(c.outline, c.authorSections)[0], 'sec:my-intro');
	assert.match(S.sectionMessages(c, 1).at(-1).content, /Introduction \[sec:my-intro\]/);
	const referenced = S.sectionRefs('\\section{Conclusion}\nSee Section~\\ref{sec:introduction}.', c, 1);
	assert.match(referenced.tex, /\\ref\{sec:my-intro\}/);
	c.authorSections.set(0, '\\section{Introduction}\nMy words.');
	assert.equal(S.sectionLabels(c.outline, c.authorSections)[0], '');
	assert.match(S.sectionMessages(c, 1).at(-1).content, /Introduction \[no label; refer by title in prose\]/);
	const unknown = S.sectionRefs('\\section{Conclusion}\nSee Section~\\ref{sec:introduction}.', c, 1);
	assert.doesNotMatch(unknown.tex, /\\ref\{\}/);
	assert.ok(unknown.changes.some((s) => /no section has/.test(s)));
});

test('accepted revision is compiled, re-reviewed and checkpointed before another round', async () => {
	const m = model([review(), plan(), review(6), { summary: 'Done', edits: [] }]);
	const compiled = [], states = [];
	const r = await R.refineDraft(m, ctx, source, async (tex) => { compiled.push(tex); return compile(); }, { protectedText, onCheckpoint: (s) => states.push(s) });
	assert.equal(compiled.length, 2);
	assert.equal(r.rounds.length, 2);
	assert.equal(r.rounds[0].accepted, true);
	assert.equal(r.rounds[1].accepted, false);
	assert.equal(r.complete, true);
	assert.match(r.text, /computed by quadrature/);
	assert.ok(A.retainsAuthorText(r.text, protectedText));
	assert.equal(states[0].rounds.length, 0, 'checkpoints must be snapshots');
	assert.equal(states.at(-1).complete, true);
	assert.match(m.calls[0].messages[0].content, /no.*page images|Do not claim to have inspected page images/);
	assert.match(R.refinementMarkdown(r), /\| overall \| 5 \| 6 \|/);
});

test('unchanged or lower scores keep the previous draft and stop', async () => {
	for (const next of [review(), review(4)]) {
		const m = model([review(), plan(), next]);
		const r = await R.refineDraft(m, ctx, source, compile, { protectedText });
		assert.equal(r.text, source);
		assert.equal(r.rounds.length, 1);
		assert.equal(r.rounds[0].accepted, false);
		assert.ok(r.rounds[0].candidate);
	}
});

test('a candidate that does not compile is never re-reviewed or promoted', async () => {
	const m = model([review(), plan(), { summary: 'Stop', edits: [] }]);
	let n = 0;
	const r = await R.refineDraft(m, ctx, source, async () => ++n === 1 ? compile() : 'Did not compile.\n./main.tex:12: bad', { protectedText });
	assert.equal(r.text, source);
	assert.equal(r.rounds[0].reason, 'The candidate did not compile.');
	assert.equal(m.calls.length, 3);
});

test('formatting feedback is sent to the reviewer; new compiler warnings veto candidates', async () => {
	const baseline = 'Compiled manuscript/main.pdf.\nWarnings:\nOverfull \\hbox (1pt too wide)';
	const m = model([review(), plan(), { summary: 'Stop', edits: [] }]);
	let n = 0;
	const r = await R.refineDraft(m, ctx, source, async () => ++n === 1 ? baseline : baseline + '\nLaTeX Warning: Reference `missing\' undefined', { protectedText });
	assert.equal(r.text, source);
	assert.match(r.rounds[0].reason, /increased LaTeX warnings/);
	assert.match(m.calls[0].messages[1].content, /Overfull/);
	assert.equal(R.compilationSucceeded('LaTeX unavailable'), false);
});

test('three rounds is a hard limit, including when every candidate fails its guards', async () => {
	const bad = plan('keep my exact words', 'discard the author');
	const m = model([review(), bad, bad, bad]);
	let compiles = 0;
	const r = await R.refineDraft(m, ctx, source, async () => { compiles++; return compile(); }, { protectedText });
	assert.equal(r.rounds.length, 3);
	assert.equal(r.complete, true);
	assert.equal(r.text, source);
	assert.equal(compiles, 1);
});

test('three successively improving rounds retain only the latest accepted version', async () => {
	const m = model([review(), plan(), review(6), plan('computed by quadrature', 'derived by quadrature'), review(7), plan('derived by quadrature', 'obtained by quadrature'), review(8)]);
	const r = await R.refineDraft(m, ctx, source, compile, { protectedText });
	assert.equal(r.rounds.length, 3);
	assert.ok(r.rounds.every((r) => r.accepted));
	assert.match(r.text, /obtained by quadrature/);
});

test('cancellation saves completed rounds; resuming does not rescore the baseline or reset the cap', async () => {
	const controller = new AbortController();
	let saved;
	const m = model([review(), plan(), review(6)]);
	await assert.rejects(R.refineDraft(m, ctx, source, compile, { protectedText, signal: controller.signal, onCheckpoint: (state) => { saved = state; if (state.rounds.length === 1) { controller.abort(); } } }), /aborted/);
	assert.equal(saved.rounds.length, 1);
	const second = model([{ summary: 'Done', edits: [] }]);
	const r = await R.refineDraft(second, ctx, source, compile, { protectedText, resume: saved });
	assert.equal(second.calls.length, 1);
	assert.equal(r.rounds.length, 2);
	assert.match(r.text, /computed by quadrature/);
	await assert.rejects(R.refineDraft(model([]), ctx, source + '\n', compile, { protectedText, resume: saved }), /changed/);
	await assert.rejects(R.refineDraft({ ...model([]), model: 'another' }, ctx, source, compile, { protectedText, resume: saved }), /changed/);
	await assert.rejects(R.refineDraft(model([]), ctx, source, compile, { protectedText, resume: { ...saved, text: saved.text.replace('computed by quadrature', 'an unreviewed edit') } }), /inconsistent/);
});

test('cancellation during candidate scoring cannot checkpoint or accept the in-flight edit', async () => {
	const controller = new AbortController();
	let saved;
	const m = model([review(), plan(), review(10)]);
	const chat = m.chat.bind(m);
	m.chat = async (...args) => { const reply = await chat(...args); if (m.calls.length === 3) { controller.abort(); } return reply; };
	await assert.rejects(R.refineDraft(m, ctx, source, compile, { signal: controller.signal, onCheckpoint: (s) => { saved = s; } }), /aborted/);
	assert.equal(saved.text, source);
	assert.equal(saved.rounds.length, 0);
});

test('a broken baseline and oversized context stop before any model calls', async () => {
	const m = model([]);
	await assert.rejects(R.refineDraft(m, ctx, source, async () => 'Did not compile.'), /baseline must compile/);
	await assert.rejects(R.refineDraft(m, ctx, source + 'x'.repeat(50_000), compile), /context budget/);
	assert.equal(m.calls.length, 0);
});

test('the in-app harness rejects a failed check rather than exiting successfully', async () => {
	const Module = require('module');
	const fs = require('fs');
	const path = require('path');
	const os = require('os');
	const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'td-app-failure-test-'));
	const load = Module._load;
	const oldMode = process.env.TD_APP_TEST_MODE, oldOut = process.env.TD_APP_TEST_OUT;
	process.env.TD_APP_TEST_MODE = 'refinement';
	process.env.TD_APP_TEST_OUT = path.join(scratch, 'results.json');
	const harness = path.resolve(__dirname, '../../../tests/app/index.js');
	try {
		Module._load = function (name, parent, ...args) {
			if (name === 'vscode') { return { extensions: { getExtension: () => ({ activate: async () => {}, isActive: true, packageJSON: { version: 'test' } }) } }; }
			if (name === './refinement' && parent.filename === harness) { return { run: async (_ext, step) => step('deliberate failure', false, 'must fail the harness') }; }
			return load.call(this, name, parent, ...args);
		};
		delete require.cache[harness];
		await assert.rejects(require(harness).run(), /in-app checks failed/);
		const result = JSON.parse(fs.readFileSync(process.env.TD_APP_TEST_OUT, 'utf8'));
		assert.equal(result.stage, 'finished');
		assert.ok(result.steps.some((s) => s.name === 'deliberate failure' && !s.ok));
	} finally {
		Module._load = load;
		delete require.cache[harness];
		if (oldMode === undefined) { delete process.env.TD_APP_TEST_MODE; } else { process.env.TD_APP_TEST_MODE = oldMode; }
		if (oldOut === undefined) { delete process.env.TD_APP_TEST_OUT; } else { process.env.TD_APP_TEST_OUT = oldOut; }
		fs.rmSync(scratch, { recursive: true, force: true });
	}
});
