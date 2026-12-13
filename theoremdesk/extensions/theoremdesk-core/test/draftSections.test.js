// Tests Draft the Paper, phase 3: writing the sections. The prompt's
// contents, the checks on each section (citations, numbers, proofs, LaTeX
// balance), assembling the manuscript, and writing with a fake model.

const assert = require('node:assert/strict');
const test = require('node:test');

const S = require('../out/draft/sections');

const outline = {
	title: 'The period of the nonlinear pendulum',
	summary: 'The period is a complete elliptic integral. Numerics agree to 3.1e-10.',
	sections: [
		{ title: 'Introduction', purpose: 'Motivate.', points: ['Small-angle period fails.'], uses: ['B1'], subsections: [] },
		{ title: 'Related work', purpose: 'Approximations.', points: ['Approximate formulas.'], uses: [], subsections: [] },
		{ title: 'The exact period', purpose: 'Derive it.', points: ['Quadrature.', 'Elliptic integral.'], uses: ['R1'], subsections: ['Energy'] },
		{ title: 'Conclusion', purpose: 'Sum up.', points: ['Exact.'], uses: ['T1'], subsections: [] },
	],
	results: [
		{ label: 'prop:period', kind: 'proposition', statement: 'T = 4 sqrt(L/g) K(k).', evidence: 'computed', materials: ['R1'], lean_name: '' },
		{ label: 'thm:energy', kind: 'theorem', statement: 'Energy is conserved.', evidence: 'conjectured', materials: ['T1'], lean_name: 'Pendulum.energy_conserved' },
	],
	literature: { introduction: { hook: '', gap: '', queries: ['x'] }, related_work: [], named_works: [] },
	figures: [],
};
const materials = {
	version: 1,
	root: '/p',
	manuscript: { file: 'manuscript/main.tex', sections: [] },
	items: [
		{ id: 'B1', kind: 'brief', source: 'README.md', title: 'Brief', text: 'Period of the pendulum.' },
		{ id: 'R1', kind: 'result', source: 'nb.ipynb', title: 'Notebook', text: 'max relative difference 3.1e-10; theta0 = 2.5 rad' },
		{ id: 'T1', kind: 'theorem', source: 'Basic.lean', title: 'theorem Pendulum.energy_conserved', text: 'energy sol t = energy sol 0', leanName: 'Pendulum.energy_conserved', proven: false },
		{ id: 'P1', kind: 'paper', source: 'references.bib', title: 'Bender', text: 'paper 0.777', key: 'bender2007' },
	],
	notes: [],
};
const citations = [
	{ key: 'bender2007', title: 'Complex trajectories', authors: ['C. Bender'], year: 2007, venue: 'J. Phys. A', use: 'Introduction', section: 'introduction', abstract: 'We study complex pendulum trajectories with 0.25 accuracy.' },
	{ key: 'lima2006', title: 'Approximations', authors: ['F. Lima'], year: 2006, venue: 'Am. J. Phys.', use: 'Approximations', section: 'related_work', abstract: 'An approximate formula good to 0.1 percent.' },
];
const ctx = (written = new Map()) => ({ outline, materials, citations, written });

test('the prompt: the section, its materials, results with support, its papers, earlier openings', () => {
	const written = new Map([[0, '\\section{Introduction}\nThe pendulum is old.\n\nMore text here.']]);
	const [system, user] = S.sectionMessages(ctx(written), 2);
	assert.match(system.content, /\\label\{<its label>\}/);
	assert.match(system.content, /Never a proof environment/);
	assert.match(user.content.split('\n').find((l) => /<- write this one/.test(l)), /3\. The exact period/);
	assert.match(user.content, /### R1: Notebook/);
	assert.doesNotMatch(user.content, /### B1/, 'only the section’s own materials in full');
	assert.match(user.content, /prop:period \(proposition; computed symbolically/);
	assert.match(user.content, /thm:energy \(theorem; conjectured \(not established\); Lean: Pendulum.energy_conserved/);
	assert.match(user.content, /bender2007/);
	assert.match(user.content, /lima2006/, 'a body section may cite every paper');
	assert.match(user.content, /The pendulum is old\./);
	assert.match(user.content, /Subsections: Energy/);
	// The introduction gets the introduction's papers; related work its own.
	assert.doesNotMatch(S.sectionMessages(ctx(), 0)[1].content, /lima2006/);
	assert.doesNotMatch(S.sectionMessages(ctx(), 1)[1].content, /bender2007/);
});

test('the answer: the latex block, without document-level commands', () => {
	const reply = 'Here it is:\n```latex\n\\documentclass{article}\n\\usepackage{x}\n\\begin{document}\n\\section{The exact period}\nText.\n\\bibliography{references}\n\\end{document}\n```\nDone.';
	assert.equal(S.extractSection(reply, 'The exact period'), '\\section{The exact period}\nText.\n');
	assert.equal(S.extractSection('Just text, no section.', 'Results'), '\\section{Results}\nJust text, no section.\n');
	// A reply cut off inside its code block still yields the section.
	assert.equal(S.extractSection('```latex\n\\section{A}\nCut off', 'A'), '\\section{A}\nCut off\n');
});

test('citations: unknown keys are removed and an empty \\cite goes', () => {
	const r = S.checkCitations('As shown~\\cite{bender2007,fake2020}. Also \\cite{made2021}. And \\citep[p.~3]{lima2006}.', new Set(['bender2007', 'lima2006']));
	assert.equal(r.tex, 'As shown~\\cite{bender2007}. Also. And \\citep[p.~3]{lima2006}.');
	assert.equal(r.changes.length, 2);
	assert.match(r.changes.join(' '), /fake2020/);
	assert.match(r.changes.join(' '), /made2021/);
	// A result's label cited by mistake becomes a \ref.
	const l = S.checkCitations('By~\\cite{prop:period,bender2007} and $-kq$ \\cite{thm:energy}.', new Set(['bender2007']), new Map([['prop:period', 'Proposition'], ['thm:energy', 'Theorem']]));
	assert.equal(l.tex, 'By~\\cite{bender2007}, (Proposition~\\ref{prop:period}) and $-kq$ (Theorem~\\ref{thm:energy}).');
	assert.equal(l.changes.length, 2);
});

test('numbers: by value in any notation, 5% tolerance; others are marked', () => {
	assert.deepEqual(S.numbersIn('3.1e-10 and 3.1\\times 10^{-10} and 3.1 × 10^-10, 2.5, 42, 2026'), [3.1e-10, 3.1e-10, 3.1e-10, 2.5]);
	assert.ok(S.knownNumber(2.6, [2.5]));
	assert.ok(!S.knownNumber(2.7, [2.5]));
	const known = S.numbersIn('3.1e-10 2.5');
	const r = S.checkNumbers('The difference is $3.1\\times 10^{-10}$ at $\\theta_0 = 2.5$.\nIt is 7.25 times faster.\nSee Sec.~4 and \\label{eq:1.5}.', known);
	const lines = r.tex.split('\n');
	assert.doesNotMatch(lines[0], /TheoremDesk/);
	assert.match(lines[1], /% TheoremDesk: check this number \(7\.25\)/);
	assert.doesNotMatch(lines[2], /TheoremDesk/, 'labels and integers are not numbers to check');
	assert.equal(r.changes.length, 1);
	// 1.9\text{e-}9 is one number (the live run's conclusion wrote it so).
	assert.equal(S.checkNumbers('drift $6.0\\text{e-}10$ and $1.9\\mathrm{e}{-9}$', S.numbersIn('6.0e-10 1.9e-9')).changes.length, 0);
});

test('proofs: no proof of a conjecture, no Lean claims without a Lean proof', () => {
	const tex = '\\begin{theorem}\\label{thm:energy}\nEnergy is conserved.\n\\end{theorem}\n\\begin{proof}\nObvious.\n\\end{proof}\nThis is formally verified in Lean.\n\\begin{proposition}\\label{prop:period}\nT.\n\\end{proposition}\n\\begin{proof}\nCompute.\n\\end{proof}';
	const r = S.checkProofs(tex, outline.results);
	assert.equal(r.changes.length, 2);
	// A proof of a conjecture: the result becomes a conjecture and the proof a heuristic argument, kept.
	assert.match(r.changes[0], /Made thm:energy a conjecture.*stated it as a theorem and gave it a proof \(now a heuristic argument/);
	assert.match(r.tex, /^\\begin\{conjecture\}\\label\{thm:energy\}\nEnergy is conserved\.\n\\end\{conjecture\}\n\\par\\noindent\\emph\{Heuristic argument\.\}\nObvious\.\n\\par\n/);
	assert.doesNotMatch(r.tex, /\\begin\{proof\}\nObvious/);
	// The established proposition keeps its proof.
	assert.match(r.tex, /\\end\{proposition\}\n\\begin\{proof\}\nCompute\./);
	assert.match(r.tex, /verified in Lean\. % TheoremDesk: no result is proven in Lean/);
	assert.doesNotMatch(r.tex, /\\label\{prop:period\} %/);
	// A conjecture stated as one is fine; Lean wording is fine when a result is proven in Lean.
	const ok = S.checkProofs('\\begin{conjecture}\\label{thm:energy}\nE.\n\\end{conjecture}\nVerified in Lean as \\texttt{X}.', [{ ...outline.results[1] }, { ...outline.results[0], evidence: 'proven_in_lean' }]);
	assert.equal(ok.changes.length, 0);
	// The label just after \end{theorem}, as the local model wrote it in a live run.
	const after = S.checkProofs('\\begin{theorem}[Energy Conservation]\nE.\n\\end{theorem}\n\\label{thm:energy}\n', outline.results);
	assert.equal(after.changes.length, 1);
	assert.match(after.changes[0], /Made thm:energy a conjecture/);
	assert.equal(after.tex, '\\begin{conjecture}[Energy Conservation]\nE.\n\\end{conjecture}\n\\label{thm:energy}\n');
	// A definition is not turned into a conjecture, only flagged.
	const def = S.checkProofs('\\begin{definition}\\label{thm:energy}\nE.\n\\end{definition}', outline.results);
	assert.match(def.changes[0], /states it as a definition/);
	assert.match(def.tex, /\\begin\{definition\}/);
	// Honest wording about Lean is not a claim.
	for (const honest of ['Energy conservation is stated but not yet proven in Lean.', 'It remains to be formalised in Lean.', 'A proof in Lean 4 is future work.']) {
		assert.equal(S.checkProofs(honest, outline.results).changes.length, 0, honest);
	}
	assert.equal(S.checkProofs('The result is proven in Lean.', outline.results).changes.length, 1);
	// What the local model wrote in a live run, with nothing proven in Lean.
	assert.ok(S.claimsLean('This work formalizes both systems within the Lean theorem prover and verifies their dynamics.'));
	assert.ok(S.claimsLean('verifying their dynamics through symbolic computation within the Lean theorem prover'));
	assert.ok(!S.claimsLean('We use Lean notation for clarity.'));
	assert.ok(!S.claimsLean('The results are derived from supplied data without formalization in Lean or additional verification.'));
	assert.ok(!S.claimsLean('There is no formalization in Lean.'));
	assert.ok(!S.claimsLean('No general theorem has been established, nor has the relationship been proven in Lean.'));
	assert.ok(S.claimsLean('The relationship was neither assumed nor computed. The theorem is proven in Lean.'));
	assert.ok(S.claimsLean('We proceed without formalization in Lean. The main theorem is verified in Lean.'));
	assert.ok(S.claimsLean('No data were supplied. The theorem is formally verified in Lean.'));
	// What the local model wrote in a live conclusion: honest, with the negation further back.
	assert.ok(!S.claimsLean("This property has not yet been established within the Lean theorem prover. Future work will focus on completing this formal proof to fully verify the conservation law within the Lean environment."));
	// An honest sentence doesn't hide a claim later in the same line.
	assert.ok(S.claimsLean('This is not yet proven in Lean. The oscillator is formally verified.'));
});

test('LaTeX balance: environments, braces, display and inline maths', () => {
	assert.equal(S.latexProblem('\\section{A}\n\\begin{equation}x\\end{equation}\n% \\begin{x}\n50\\% of {a}'), undefined);
	assert.match(S.latexProblem('\\begin{theorem}\nx\n\\end{proposition}'), /\\begin\{theorem\} on line 1 is closed by \\end\{proposition\} on line 3/);
	assert.match(S.latexProblem('\\begin{proof}\nx'), /never closed/);
	assert.match(S.latexProblem('\\end{proof}'), /no matching/);
	assert.match(S.latexProblem('\\textbf{a'), /never closed/);
	assert.match(S.latexProblem('a}'), /line 1 with no matching/);
	assert.match(S.latexProblem('\\[ x'), /Display maths/);
	assert.match(S.latexProblem('$x'), /odd number/);
	assert.equal(S.latexProblem('costs \\$5 and \\{set\\}'), undefined);
	assert.equal(S.tidyLatex('\\texttt{Pendulum.energy_conserved} and $a_1$'), '\\texttt{Pendulum.energy\\_conserved} and $a_1$');
	// What the local model wrote in a live run: align inside equation, and a kind as the result's name.
	assert.equal(S.tidyLatex('\\begin{equation}\n  \\label{eq:eom}\n  \\begin{align}\n    a &= b\n  \\end{align}\n\\end{equation}'), '\\begin{align}\\label{eq:eom}\n\n    a &= b\n  \\end{align}');
	assert.equal(S.tidyLatex('\\begin{result}[numerical_result]\nx\n\\end{result} \\begin{theorem}[Energy]'), '\\begin{result}\nx\n\\end{result} \\begin{theorem}[Energy]');
	assert.match(S.theoremPreamble('', '\\begin{result}x\\end{result}'), /\\newtheorem\{result\}\{Result\}/);
	// Underscores in text are escaped; in maths, names and comments they stay.
	assert.equal(
		S.escapeTextUnderscores('The energy_conserved result, $a_1$, \\(b_2\\), \\label{thm:a_b}, \\ref{x_y}, \\texttt{c_d} % e_f\n\\begin{align}\nx_1 &= y\n\\end{align}\nand \\$5 g_h $$z_3$$.'),
		'The energy\\_conserved result, $a_1$, \\(b_2\\), \\label{thm:a_b}, \\ref{x_y}, \\texttt{c_d} % e_f\n\\begin{align}\nx_1 &= y\n\\end{align}\nand \\$5 g\\_h $$z_3$$.',
	);
	assert.equal(S.plainRefs('\\usepackage{amsmath}', 'see \\cref{a} and \\Cref{b}, \\autoref{c}').body, 'see \\ref{a} and \\ref{b}, \\ref{c}');
	assert.equal(S.plainRefs('\\usepackage[capitalize]{cleveref}\\usepackage{hyperref}', '\\cref{a} \\autoref{c}').changed, false);
});

const REVTEX = `\\documentclass[aps,prl,reprint]{revtex4-2}
\\usepackage{amsmath}

\\begin{document}

\\title{The pendulum}
\\author{A. Author}
\\begin{abstract}
Write a short summary.
\\end{abstract}

\\maketitle

\\section{Introduction}
Old text.

\\section{Results}
Old results.

\\nocite{bender2007}
\\bibliography{references}

\\end{document}
`;

test('assembly: keeps the preamble, title block and bibliography; replaces body and abstract', () => {
	const sections = [
		{ index: 1, tex: '\\section{Exact}\n\\begin{proposition}\\label{prop:period}\nT.\n\\end{proposition}\n\\begin{proof}\nx\n\\end{proof}' },
		{ index: 0, tex: '\\section{Introduction}\nNew text.' },
	];
	const a = S.assembleManuscript(REVTEX, sections, 'A new abstract.');
	assert.match(a.text, /\\title\{The pendulum\}/);
	assert.match(a.text, /\\begin\{abstract\}\nA new abstract\.\n\\end\{abstract\}/);
	assert.doesNotMatch(a.text, /Old text|Old results|Write a short summary/);
	assert.ok(a.text.indexOf('New text') < a.text.indexOf('\\section{Exact}'), 'sections in outline order');
	assert.match(a.text, /\\section\{Exact\}[\s\S]*\\nocite\{bender2007\}\n\\bibliography\{references\}\n\n\\end\{document\}/);
	assert.match(a.text, /\\usepackage\{amsthm\}\n\\newtheorem\{proposition\}\{Proposition\}\n[\s\S]*\\begin\{document\}/);
	// The spans map manuscript lines back to sections.
	const lines = a.text.split('\n');
	for (const s of a.spans) {
		assert.match(lines[s.start - 1], /^\\section\{/);
	}
	const exact = a.spans.find((s) => s.index === 1);
	assert.deepEqual(S.sectionAtLine(a.spans, exact.start + 2), { index: 1, line: 3 });
	assert.equal(S.sectionAtLine(a.spans, 1), undefined);
	// No sections after the abstract: added before the bibliography.
	const bare = S.assembleManuscript('\\documentclass{article}\n\\begin{document}\nHello.\n\\bibliography{r}\n\\end{document}\n', [{ index: 0, tex: '\\section{A}\nB.' }]);
	assert.match(bare.text, /Hello\.\n\n\\section\{A\}\nB\.\n\n\\bibliography\{r\}/);
	assert.equal(bare.notes.length, 1);
	// Comments in the preamble and body (the reference template has them) don't shift where it cuts.
	const commented = REVTEX.replace('\\usepackage{amsmath}', '\\usepackage{amsmath}\n% A comment, with a long tail of text that is not code.\n\\newcommand{\\x}{y}% trailing comment').replace('Old text.', 'Old text. % \\section{Not one}');
	const c = S.assembleManuscript(commented, sections, 'A new abstract.');
	assert.match(c.text, /% A comment, with a long tail of text that is not code\.\n\\newcommand\{\\x\}\{y\}% trailing comment\n/);
	assert.match(c.text, /\\newtheorem\{proposition\}\{Proposition\}\n\n\\begin\{document\}\n\n\\title\{The pendulum\}/);
	assert.match(c.text, /\\begin\{abstract\}\nA new abstract\.\n\\end\{abstract\}\n\n\\maketitle\n\n\\section\{Introduction\}\nNew text\./);
	assert.doesNotMatch(c.text, /Old text/);
});

test('theorem preamble: only what is missing, numbered together', () => {
	assert.equal(S.theoremPreamble('\\usepackage{amsthm}\n\\newtheorem{theorem}{Theorem}', '\\begin{theorem}x\\end{theorem}\\begin{proof}\\end{proof}'), '');
	const p = S.theoremPreamble('\\usepackage{amsthm}\n\\newtheorem{theorem}{Theorem}', '\\begin{theorem}\\end{theorem}\\begin{lemma}\\end{lemma}\\begin{definition}\\end{definition}');
	assert.match(p, /\\newtheorem\{lemma\}\[theorem\]\{Lemma\}/);
	assert.match(p, /\\theoremstyle\{definition\}\n\\newtheorem\{definition\}\[theorem\]\{Definition\}/);
	assert.doesNotMatch(p, /usepackage\{amsthm\}/);
	assert.match(S.theoremPreamble('', '\\begin{proof}x\\end{proof}'), /\\usepackage\{amsthm\}/);
	assert.equal(S.theoremPreamble('', 'plain text'), '');
});

test('compile errors: found by file and line', () => {
	const out = 'Did not compile.\n./main.tex:57: Undefined control sequence.\n! Emergency stop.';
	assert.deepEqual(S.firstLatexError(out, 'main.tex'), { line: 57, message: 'Undefined control sequence.' });
	assert.deepEqual(S.firstLatexError('C:\\tmp\\x\\main.tex:3: Missing $ inserted.', 'main.tex'), { line: 3, message: 'Missing $ inserted.' });
	assert.equal(S.firstLatexError('Compiled main.pdf.', 'main.tex'), undefined);
});

test('saved sections: resumed only for the same outline section', () => {
	const text = `${S.sectionHeader('The exact period')}\\section{The exact period}\nX.\n`;
	assert.equal(S.savedSection(text, 'The exact period'), '\\section{The exact period}\nX.\n');
	assert.equal(S.savedSection(text, 'Another title'), undefined);
	const crlfBody = '\\section{The exact period}\r\nAuthor-edited body.\r\n';
	assert.equal(S.savedSection(S.sectionHeader('The exact period').replace(/\n/g, '\r\n') + crlfBody, 'The exact period'), crlfBody);
	assert.equal(S.sectionFileName(2, 'The exact period: elliptic K(k)!'), '03-the-exact-period-elliptic-k-k.tex');
});

function fakeModel(replies) {
	const calls = [];
	return {
		model: 'fake',
		calls,
		async chat(messages) {
			calls.push(messages);
			const r = replies.shift();
			return { content: r, toolCalls: [], finishReason: 'stop' };
		},
	};
}

const fullerConclusion = '\\section{Conclusion}\n' + [
	'We studied the period of the nonlinear pendulum using the symbolic calculation in the supplied materials. The resulting expression relates the period to an elliptic integral. This is a computed result, and its interpretation should remain tied to that derivation rather than being presented as an independently formalised theorem.',
	'The scope of the calculation is the model and assumptions already described in the paper. Its numerical comparison supports the stated agreement within that setting. It does not establish a broader claim for different systems or replace the argument needed for the separate statement about conservation of energy.',
	'The conservation statement therefore remains a conjecture in this manuscript. Distinguishing this open question from the computed period clarifies what the present work contributes and what it leaves unresolved. The supported symbolic expression and the reported numerical comparison provide the conclusions available from the current materials, without assuming additional experiments or proofs.'
].join('\n\n');

test('conclusions request a substantive synthesis and get one combined length rewrite', async () => {
	assert.equal(S.thinConclusion(fullerConclusion, outline, 3), false);
	assert.equal(S.thinConclusion('\\section{Conclusion}\nWe computed it.', outline, 3), true);
	assert.equal(S.thinConclusion('\\section{Introduction}\nShort is fine.', outline, 0), false);
	assert.match(S.sectionMessages(ctx(), 3).at(-1).content, /three substantive short paragraphs/);
	const m = fakeModel(['\\section{Conclusion}\nWe computed the period.', fullerConclusion]);
	const options = [], chat = m.chat.bind(m);
	m.chat = async (messages, opts) => { options.push(opts); return chat(messages); };
	const written = await S.writeSection(m, ctx(), 3);
	assert.equal(m.calls.length, 2);
	assert.equal(options[0].maxTokens, 2000, 'the existing token cap is already ample');
	assert.match(written.changes[0], /conclusion was too short/);
	assert.equal(S.thinConclusion(written.tex, outline, 3), false);
});

test('a longer conclusion cannot introduce a Lean claim; a stubborn short ending stays flagged', async () => {
	const short = '\\section{Conclusion}\nWe computed the period.';
	const worse = fakeModel([short, fullerConclusion + '\nThis is formally verified in Lean.']);
	const a = await S.writeSection(worse, ctx(), 3);
	assert.ok(S.thinConclusion(a.tex, outline, 3));
	assert.doesNotMatch(a.tex, /formally verified/);
	assert.ok(a.changes.some((s) => /conclusion is still shorter/.test(s)));
	const stubborn = fakeModel([short, short]);
	const b = await S.writeSection(stubborn, ctx(), 3);
	assert.equal(stubborn.calls.length, 2);
	assert.ok(b.changes.some((s) => /conclusion is still shorter/.test(s)));
});

test('writing a section: checked, and retried once when its LaTeX does not balance', async () => {
	const bad = '```latex\n\\section{The exact period}\n\\begin{proposition}\\label{prop:period}\nT~\\cite{fake1}.\n\\end{theorem}\n```';
	const good = '```latex\n\\section{The exact period}\n\\begin{proposition}\\label{prop:period}\nT~\\cite{bender2007,fake1}, at 9.99.\n\\end{proposition}\n```';
	const model = fakeModel([bad, good]);
	const w = await S.writeSection(model, ctx(), 2);
	assert.equal(model.calls.length, 2);
	assert.match(model.calls[1].at(-1).content, /closed by \\end\{theorem\}/);
	assert.equal(w.problem, undefined);
	assert.match(w.tex, /\\cite\{bender2007\}, at 9\.99\. % TheoremDesk: check this number \(9\.99\)/);
	assert.match(w.changes[0], /Rewritten once/);
	assert.ok(w.changes.some((c) => /fake1/.test(c)));
	// A good first answer is kept with one call.
	const once = fakeModel(['```latex\n\\section{Introduction}\nFine.\n```']);
	const w2 = await S.writeSection(once, ctx(), 0);
	assert.equal(once.calls.length, 1);
	assert.deepEqual(w2.changes, []);
});

test('missing results: noted when a body section states none of its results', () => {
	const none = S.checkSection('\\section{The exact period}\nIn words only.', ctx(), 2);
	assert.ok(none.changes.some((c) => /Not stated with its label in any section yet: prop:period/.test(c)));
	// Stated here, or already in another section, or a framing section: no note.
	assert.ok(!S.checkSection('\\section{The exact period}\n\\begin{proposition}\\label{prop:period}T.\\end{proposition}', ctx(), 2).changes.some((c) => /Not stated/.test(c)));
	assert.ok(!S.checkSection('\\section{The exact period}\nSee above.', ctx(new Map([[1, '\\label{prop:period}']])), 2).changes.some((c) => /Not stated/.test(c)));
	assert.ok(!S.checkSection('\\section{Conclusion}\nDone.', ctx(), 3).changes.some((c) => /Not stated/.test(c)));
	// A label defined twice is noted.
	const twice = S.checkSection('\\section{The exact period}\n\\begin{proposition}\\label{prop:period}T.\\end{proposition}\n\\begin{equation}\\label{eq:x}x\\end{equation}\n\\begin{equation}\\label{eq:x}y\\end{equation}', ctx(), 2);
	assert.ok(twice.changes.some((c) => /Labelled more than once: eq:x/.test(c)));
	// The prompt says where a numerical result goes.
	assert.match(S.sectionMessages(ctx(), 2)[0].content, /numerical: state it in a result environment/);
	// A result an earlier section states is listed for \ref, not to state again; a restatement is relabelled.
	const earlier = ctx(new Map([[1, '\\begin{proposition}\\label{prop:period}T.\\end{proposition}']]));
	const prompt = S.sectionMessages(earlier, 2).at(-1).content;
	assert.match(prompt, /Already stated in earlier sections[^\n]*prop:period/);
	assert.doesNotMatch(prompt, /Results this section's materials support: prop:period/);
	const restated = S.checkSection('\\section{The exact period}\n\\begin{proposition}\\label{prop:period}T.\\end{proposition}', earlier, 2);
	assert.match(restated.tex, /\\label\{prop:period-again\}/);
	assert.ok(restated.changes.some((c) => /Stated again although an earlier section states it: prop:period/.test(c)));
	// A later section doesn't count (when sections are resumed out of order).
	assert.match(S.checkSection('\\section{The exact period}\n\\begin{proposition}\\label{prop:period}T.\\end{proposition}', ctx(new Map([[3, '\\label{prop:period}']])), 2).tex, /\\label\{prop:period\}/);
});

test('writing a section: asked once more for results it left out', async () => {
	const prose = '```latex\n\\section{The exact period}\nThe period is an elliptic integral.\n```';
	const stated = '```latex\n\\section{The exact period}\n\\begin{proposition}\\label{prop:period}\nT = 4 sqrt(L/g) K(k).\n\\end{proposition}\n```';
	const model = fakeModel([prose, stated]);
	const w = await S.writeSection(model, ctx(), 2);
	assert.equal(model.calls.length, 2);
	assert.match(model.calls[1].at(-1).content, /prop:period \(proposition; [^)]+\): T = 4/);
	assert.match(w.tex, /\\label\{prop:period\}/);
	assert.match(w.changes[0], /Rewritten once: it left out prop:period/);
	// A rewrite that still leaves it out is not kept, and the note stays.
	const stubborn = fakeModel([prose, prose]);
	const w2 = await S.writeSection(stubborn, ctx(), 2);
	assert.equal(stubborn.calls.length, 2);
	assert.ok(w2.changes.some((c) => /Not stated with its label/.test(c)));
	assert.match(S.sectionMessages(ctx(), 2)[0].content, /numerical: state it in a result environment/);
});

test('the abstract: plain text, no citations, numbers checked', async () => {
	const model = fakeModel(['**Abstract:** We find the period~\\cite{bender2007}. It agrees to 3.1e-10 and 4.4.']);
	const a = await S.writeAbstract(model, ctx(new Map([[0, '\\section{Introduction}\nX.']])));
	assert.match(a.tex, /^We find the period\. It agrees to 3\.1e-10 and 4\.4\. % TheoremDesk: check this number \(4\.4\)/);
	assert.equal(a.changes.length, 2);
	// A false Lean claim is asked for again; kept only if the rewrite drops it, else flagged.
	const lean = fakeModel(['This work formalizes the pendulum within the Lean theorem prover.', 'We compute the period of the pendulum.']);
	const b = await S.writeAbstract(lean, ctx());
	assert.equal(lean.calls.length, 2);
	assert.equal(b.tex, 'We compute the period of the pendulum.');
	assert.match(b.changes[0], /Rewrote the abstract once/);
	const stubborn = fakeModel(['It is verified in Lean.', 'It is formally verified in Lean.']);
	const c = await S.writeAbstract(stubborn, ctx());
	assert.match(c.tex, /% TheoremDesk: no result is proven in Lean/);
});

test('the abstract: "proven" only where a result is proven, argued or cited', async () => {
	const R = outline.results;
	// Computed and conjectured results: no proof claims.
	assert.deepEqual(S.unsupportedProofs('We prove that the period is an elliptic integral.', R), ['We prove that the period is an elliptic integral.']);
	assert.equal(S.unsupportedProofs('The period is proven to be exact. It is computed symbolically.', R).length, 1);
	// Honest wording is not a claim.
	for (const ok of ['Energy conservation is not proven.', 'A proof remains open.', 'Energy conservation remains to be proven.', 'We compute the period symbolically.', 'Its proof is left open.', 'This is a proof of concept.']) {
		assert.deepEqual(S.unsupportedProofs(ok, R), [], ok);
	}
	// With an argued result, "prove" is fine, except for a conjecture.
	const argued = [{ ...R[0], evidence: 'argued' }, R[1]];
	assert.deepEqual(S.unsupportedProofs('We prove that the period is exact.', argued), []);
	assert.equal(S.unsupportedProofs('We prove the conjecture that energy is conserved.', argued).length, 1);
	assert.deepEqual(S.unsupportedProofs('We prove the period formula; the conjecture on energy remains open.', argued), []);
	assert.equal(S.unsupportedProofs('We prove that energy is conserved.', argued).length, 1);
	const mixed = [R[0], { ...R[1], evidence: 'argued' }];
	assert.equal(S.unsupportedProofs('We prove the period formula.', mixed).length, 1);
	assert.deepEqual(S.unsupportedProofs('We prove that energy is conserved.', mixed), []);
	assert.equal(S.unsupportedProofs('We prove our results.', mixed).length, 1);
	// The abstract is sent back once, and kept only if better.
	const model = fakeModel(['We prove that the period is an elliptic integral.', 'We derive the period symbolically as an elliptic integral.']);
	const a = await S.writeAbstract(model, ctx());
	assert.equal(model.calls.length, 2);
	assert.match(model.calls[1].at(-1).content, /It says something is proven, but no result of this paper is: "We prove that the period/);
	assert.equal(a.tex, 'We derive the period symbolically as an elliptic integral.');
	assert.match(a.changes[0], /Rewrote the abstract once: it said something is proven, but/);
	// Still claimed after the rewrite: flagged.
	const stubborn = fakeModel(['We prove it.', 'We rigorously prove it.']);
	const b = await S.writeAbstract(stubborn, ctx());
	assert.match(b.tex, /% TheoremDesk: says something is proven that the results don't support/);
	assert.ok(b.changes.some((c) => /Flagged\./.test(c)));
	// The prompt says it.
	assert.match(model.calls[0][0].content, /a computed result is derived or computed/);
});

test('abstract rewrites must improve a claim count without worsening another', async () => {
	const tradeoff = fakeModel(['We prove the period formula.', 'The period is verified in Lean.']);
	const a = await S.writeAbstract(tradeoff, ctx());
	assert.equal(tradeoff.calls.length, 2);
	assert.match(a.tex, /^We prove the period formula\./);
	assert.ok(!a.changes.some((c) => /Rewrote/.test(c)));
	const improvement = fakeModel(['We prove the period formula in Lean.', 'We prove the period formula.']);
	const b = await S.writeAbstract(improvement, ctx());
	assert.equal(improvement.calls.length, 2);
	assert.match(b.tex, /^We prove the period formula\./);
	assert.ok(b.changes.some((c) => /Rewrote/.test(c)));
	assert.match(b.tex, /check the wording/);
});

test('writing a section: a false Lean claim is sent back once', async () => {
	const model = fakeModel(['```latex\n\\section{Introduction}\nThis is formally verified in Lean.\n```', '```latex\n\\section{Introduction}\nWe compute the period.\n```']);
	const w = await S.writeSection(model, ctx(), 0);
	assert.equal(model.calls.length, 2);
	assert.match(model.calls[1].at(-1).content, /no result of this paper is proven in Lean/);
	assert.equal(w.tex.trim(), '\\section{Introduction}\\label{sec:introduction}\nWe compute the period.');
	assert.match(w.changes[0], /Rewritten once: it claimed a Lean proof/);
});

test('a result stated twice in a section: the second statement and its proof are removed', () => {
	const tex = '\\section{The exact period}\n\\begin{proposition}\\label{prop:period}\nT = 4K.\n\\end{proposition}\n\nSome text.\n\n\\begin{proposition}\nT = 4K again.\n\\end{proposition}\n\\label{prop:period}\n\\begin{proof}\nBy quadrature.\n\\end{proof}\n\nMore text.\n';
	const r = S.checkSection(tex, ctx(), 2);
	assert.equal((r.tex.match(/\\label\{prop:period\}/g) ?? []).length, 1);
	assert.match(r.tex, /T = 4K\./);
	assert.doesNotMatch(r.tex, /again|By quadrature/);
	assert.match(r.tex, /Some text\.\n\nMore text\./);
	assert.ok(r.changes.some((c) => /Removed a second statement of prop:period \(and its proof\)/.test(c)));
	assert.ok(!r.changes.some((c) => /Labelled more than once/.test(c)));
	assert.equal(r.problem, undefined);
	// The label also on an equation, before the statement: the statement keeps it.
	const eq = S.checkSection('\\section{The exact period}\n\\begin{equation}\\label{prop:period}\nT = 4K\n\\end{equation}\n\\begin{proposition}\\label{prop:period}\nThe period.\n\\end{proposition}\nAnd \\begin{align}x\\label{prop:period}\\end{align}\n', ctx(), 2);
	assert.match(eq.tex, /\\begin\{equation\}\\label\{prop:period-eq1\}/);
	assert.match(eq.tex, /\\begin\{proposition\}\\label\{prop:period\}/);
	assert.match(eq.tex, /x\\label\{prop:period-eq2\}/);
	assert.ok(eq.changes.some((c) => /prop:period \(now prop:period-eq1, prop:period-eq2\)/.test(c)));
	assert.ok(!eq.changes.some((c) => /Labelled more than once/.test(c)));
	// A label that isn't a result's, or a single statement, is left alone.
	assert.deepEqual(S.repeatedResults('\\begin{lemma}\\label{lem:x}A\\end{lemma}\\begin{lemma}\\label{lem:x}B\\end{lemma}', outline.results).changes, []);
	assert.deepEqual(S.repeatedResults(tex.split('Some text.')[0], outline.results).changes, []);
});

test('section labels: each heading labelled, guessed section references pointed at the right one or flagged', () => {
	const labels = S.sectionLabels(outline);
	assert.equal(new Set(labels).size, outline.sections.length);
	assert.ok(labels.every((l) => /^sec:[a-z0-9-]+$/.test(l)));
	// The prompt lists them.
	assert.ok(S.sectionMessages(ctx(), 2).at(-1).content.includes(`[${labels[3]}]`));
	const exact = outline.sections[2].title;
	const guessed = `sec:${exact.toLowerCase().split(/\W+/).filter((w) => w.length > 2).slice(-1)[0]}`;
	const r = S.sectionRefs(`\\section{${exact}}\\label{sec:mine}\nAs in Section~\\ref{sec:mine} and Section~\\ref{${guessed}}.\nSee Section~\\ref{sec:zzz_nowhere}.\nAnd Section~\\ref{${labels[0]}}.`, ctx(), 0);
	assert.ok(r.tex.startsWith(`\\section{${exact}}\\label{${labels[0]}}\n`));
	assert.match(r.tex, new RegExp(`Section~\\\\ref\\{${labels[0]}\\} and Section~\\\\ref\\{${labels[2]}\\}`));
	assert.match(r.tex, /sec:zzz_nowhere\}\. % TheoremDesk: no section is labelled sec:zzz_nowhere/);
	assert.ok(r.changes.some((c) => /no section has: sec:zzz_nowhere/.test(c)));
	assert.ok(r.changes.some((c) => c.includes(`${guessed} → ${labels[2]}`)));
	// A written section gets its label through the checks.
	assert.match(S.checkSection('\\section{Introduction}\nHi.', ctx(), 0).tex, new RegExp(`^\\\\section\\{Introduction\\}\\\\label\\{${labels[0]}\\}`));
});

test('writing a section: a figure its text never refers to is sent back once', async () => {
	const fig = { id: 'fig_curve', label: 'fig:curve', caption: 'The period against amplitude.', env: '\\begin{figure}[t]\n\\centering\n\\includegraphics{x.pdf}\n\\caption{C.}\\label{fig:curve}\n\\end{figure}', file: 'x.pdf', origin: 'generated', materials: [], section: 0 };
	const withFig = { ...ctx(), figures: [fig] };
	const silent = '```latex\n\\section{Introduction}\nWe compute the period.\n\nIt grows with amplitude.\n```';
	const refers = '```latex\n\\section{Introduction}\nWe compute the period.\n\nIt grows with amplitude (Figure~\\ref{fig:curve}).\n```';
	const model = fakeModel([silent, refers]);
	const w = await S.writeSection(model, withFig, 0);
	assert.equal(model.calls.length, 2);
	assert.match(model.calls[1].at(-1).content, /never refers to this figure[^]*fig:curve: The period against amplitude\./);
	assert.match(w.changes[0], /Rewritten once: it didn't refer to fig:curve/);
	// Placed after the paragraph that refers to it, not at the end with a note.
	assert.match(w.tex, /\(Figure~\\ref\{fig:curve\}\)\.\n\n\\begin\{figure\}/);
	assert.ok(!w.changes.some((c) => /placed at the end/.test(c)));
	// A rewrite that still doesn't refer to it is not kept; the figure goes at the end.
	const stubborn = fakeModel([silent, silent]);
	const w2 = await S.writeSection(stubborn, withFig, 0);
	assert.equal(stubborn.calls.length, 2);
	assert.ok(w2.changes.some((c) => /fig:curve is placed at the end/.test(c)));
	// A figure for another section doesn't ask for a rewrite.
	const other = fakeModel([silent]);
	await S.writeSection(other, { ...ctx(), figures: [{ ...fig, section: 2 }] }, 0);
	assert.equal(other.calls.length, 1);
});

test('compile and fix: an error goes back to its section, at most twice per section', async () => {
	const written = [
		{ index: 0, title: 'Introduction', tex: '\\section{Introduction}\nFine.', changes: [] },
		{ index: 2, title: 'The exact period', tex: '\\section{The exact period}\nLine two.\n\\badmacro here.', changes: ['earlier'] },
	];
	const compiles = [];
	const compile = async (text) => {
		compiles.push(text);
		const bad = text.split('\n').findIndex((l) => l.includes('\\badmacro'));
		return bad >= 0 ? `Did not compile.\n./main.tex:${bad + 1}: Undefined control sequence.` : 'Compiled manuscript/main.pdf.';
	};
	const model = fakeModel(['```latex\n\\section{The exact period}\nLine two.\nFixed here.\n```']);
	const r = await S.compileAndFix(model, ctx(), REVTEX, written, 'Abs.', compile, { fileName: 'main.tex' });
	assert.equal(r.compiled, true);
	assert.equal(compiles.length, 2);
	assert.match(model.calls[0][1].content, /Line 3 of the section: \\badmacro here\.\npdflatex: Undefined control sequence\./);
	assert.match(r.assembled.text, /Fixed here\./);
	const fixed = r.written.find((w) => w.index === 2);
	assert.deepEqual(fixed.changes.slice(0, 2), ['earlier', 'Fixed for pdflatex: Line 3 of the section: \\badmacro here.']);
	// A model that never fixes it: two attempts, then the report.
	const stubborn = fakeModel(['```latex\n\\section{The exact period}\n\\badmacro\n```', '```latex\n\\section{The exact period}\n\\badmacro\n```']);
	const r2 = await S.compileAndFix(stubborn, ctx(), REVTEX, written, undefined, compile, { fileName: 'main.tex' });
	assert.equal(r2.compiled, false);
	assert.equal(stubborn.calls.length, 2);
	// An error outside the sections (the preamble) isn't sent to the model.
	const none = fakeModel([]);
	const r3 = await S.compileAndFix(none, ctx(), REVTEX, written, undefined, async () => "Did not compile.\n./main.tex:1: LaTeX Error: File `x.sty' not found.", { fileName: 'main.tex' });
	assert.equal(r3.compiled, false);
	assert.equal(none.calls.length, 0);
	// No LaTeX at all.
	const r4 = await S.compileAndFix(none, ctx(), REVTEX, written, undefined, async () => {
		throw new Error('spawn pdflatex ENOENT');
	}, { fileName: 'main.tex' });
	assert.equal(r4.compiled, undefined);
	assert.match(r4.report, /ENOENT/);
});
