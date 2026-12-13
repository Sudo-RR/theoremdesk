// Draft the Paper, stage 3: writing the sections. One model call per
// section (a whole paper at once is too much for the local model), each
// given the paper's plan, the section's materials, the results with how
// each is supported, the papers it may cite, and the start of the sections
// already written. Each answer is checked before it is kept: unknown
// citation keys are removed, numbers that match nothing in the materials
// are marked for the author, proofs of conjectures and claims of Lean
// proofs that don't exist are flagged, and environments and braces must
// balance. The sections are then assembled into the manuscript, keeping its
// preamble, title block and bibliography. Free of the `vscode` API.
//
// The section prompt is adapted from PaperOrchestra's section-writing agent
// (Google Research, Apache-2.0; see NOTICE): its rules on numbers, exact
// citation keys, grounded maths, booktabs tables and matching environments,
// with additions for mathematics and physics (theorem environments with the
// outline's labels, wording that matches each result's support, and no
// proofs of conjectures).

import { ChatMessage } from '../llm';
import { JsonModel } from '../wizard';
import { CitationEntry } from './literature';
import { Material, Materials } from './materials';
import { DraftFigure, figuresPrompt, placeFigures, unreferencedFigures } from './figures';
import { DraftMode, Evidence, Outline, OutlineResult, OutlineSection } from './outline';

// ---------------------------------------------------------------------------
// The prompt

const SUPPORT_WORDS: Record<Evidence, string> = {
	proven_in_lean: 'proven in Lean',
	computed: 'computed symbolically',
	numerical: 'numerical',
	cited: 'from the literature',
	argued: 'argued in the text',
	conjectured: 'conjectured (not established)',
};

const RULES = `Rules:
1. Write only the section asked for. Start with \\section{<its title>}; use \\subsection for the subsections the outline lists. No preamble, \\documentclass, \\usepackage, \\begin{document}, \\title, abstract, \\maketitle, \\bibliography or \\end{document}.
2. Cover the section's purpose and every one of its points, in order, as connected prose in the style of a journal paper: precise, dense and objective. No bullet lists unless the content really is a list.
3. Numbers: use only values that appear in the materials or the results, exactly as given there. Never invent a value, measurement, error, count or percentage. If a number you would like is not given, say it in words instead.
4. Results: the introduction and the conclusion state no results in environments; they describe them in words and refer to them with \\ref{<label>}. Other sections state each result they present in an environment (theorem, proposition, lemma, corollary, definition, conjecture, or result for a numerical result) followed by \\label{<its label>}, with exactly the label from the results list. The wording must match how the result is supported:
   - proven in Lean: say it is formally verified in Lean and name the Lean result as \\texttt{Its.name} (write underscores as \\_). A short proof sketch in a proof environment is fine.
   - computed symbolically: say it is derived or computed; the derivation can go in a proof environment.
   - numerical: state it in a result environment (\\begin{result} ... \\end{result} with its \\label), saying it is a numerical result and how it was obtained. Not a theorem and no proof environment.
   - argued in the text: give the argument, in a proof environment if it is short.
   - from the literature: cite the paper it comes from; no proof.
   - conjectured: use the conjecture environment or say "we conjecture". Never a proof environment, and never call it proven or verified.
   Never say that anything is proven, verified or formalised in Lean unless its support is "proven in Lean".
5. Citations: cite only with \\cite{key}, using keys from the list of papers exactly as written. Use each paper's abstract to say accurately what it did. Never cite a paper that is not in the list; citing none is fine. \\cite is only for papers: refer to the paper's own results with \\ref{<label>}.
6. Maths: notation consistent with the materials; displayed equations in equation or align environments; define each symbol where it first appears. Keep the maths accurate and grounded in the materials, never decorative.
7. Tables only for values in the materials, in booktabs style (\\toprule, \\midrule, \\bottomrule). No figure environments and no \\includegraphics: TheoremDesk places the figures listed under Figures; refer to them with Figure~\\ref{<label>}.
8. The LaTeX must compile: every \\begin{...} has its matching \\end{...}, braces balance, and %, &, # and _ in text are escaped. Use \\ref{<label>} only with the labels you are given: the results, the figures and the sections.
9. Answer with the section only, in one \`\`\`latex code block, and nothing else.`;

export const SECTION_SYSTEM: Record<DraftMode, string> = {
	'math-physics': `You are an experienced researcher in mathematics and theoretical physics, writing one section of a paper in LaTeX from the paper's outline and the project's materials. A mathematics or physics paper states its results precisely and says how each is established, keeping what is proven apart from what is computed, measured or conjectured.

${RULES}`,
	ml: `You are an experienced machine-learning researcher, writing one section of a paper in LaTeX from the paper's outline and the project's materials (method, experiments and results). Claims must match the experiments in the materials: don't generalise beyond the datasets and evaluations reported.

${RULES}`,
};

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).trimEnd()} [...]` : s);

/** The papers a section may cite: the introduction's for the introduction, related work's for related work, else all. */
export function citationsFor(section: OutlineSection, index: number, citations: CitationEntry[]): CitationEntry[] {
	const t = section.title.toLowerCase();
	if (index === 0 || /introduc/.test(t)) {
		const intro = citations.filter((c) => c.section === 'introduction');
		return intro.length ? intro : citations;
	}
	if (/related|previous|prior|background|literature/.test(t)) {
		const related = citations.filter((c) => c.section === 'related_work');
		return related.length ? related : citations;
	}
	return citations;
}

/** Whether a section frames the paper (introduction, conclusion): it describes results rather than stating them. */
export function isFraming(outline: Outline, index: number): boolean {
	return index === 0 || index === outline.sections.length - 1 || /introduc|conclu|discussion|summary|outlook/i.test(outline.sections[index].title);
}

export function isConclusion(outline: Outline, index: number): boolean {
	return /conclu|discussion|summary|outlook/i.test(outline.sections[index].title) || (index > 0 && index === outline.sections.length - 1);
}

/** A size check, not a judgement of the conclusion's scientific quality. */
export function thinConclusion(tex: string, outline: Outline, index: number): boolean {
	if (!isConclusion(outline, index)) { return false; }
	const body = stripComments(tex).replace(/\\(?:sub)*section\*?\{[^}]*\}/g, '').replace(/\\label\{[^}]*\}/g, '').trim();
	const words = body.match(/\b[\p{L}][\p{L}'-]*\b/gu) ?? [];
	const paragraphs = body.split(/\n\s*\n|\\par\b/).filter((p) => (p.match(/\b[\p{L}][\p{L}'-]*\b/gu) ?? []).length >= 15);
	return words.length < 120 || paragraphs.length < 3;
}

/** The start of a written section, for the next ones to stay consistent with: its first paragraph or so. */
export function sectionOpening(tex: string, max = 600): string {
	const body = tex.replace(/(^|[^\\])%.*$/gm, '$1').trim();
	const paragraphs = body.split(/\n\s*\n/);
	let out = '';
	for (const p of paragraphs) {
		out += `${out ? '\n\n' : ''}${p.trim()}`;
		if (out.length >= max / 2) {
			break;
		}
	}
	return cut(out, max);
}

function resultLine(r: OutlineResult): string {
	return `- ${r.label} (${r.kind}; ${SUPPORT_WORDS[r.evidence]}${r.lean_name ? `; Lean: ${r.lean_name}` : ''}; from ${r.materials.join(', ') || 'no material'}): ${r.statement}`;
}

export function materialBlock(m: Material, max: number): string {
	return `### ${m.id}: ${m.title}\n*${m.source}*${m.kind === 'theorem' ? ` · ${m.proven ? 'proven' : 'not yet proven (sorry)'}` : ''}\n\n${cut(m.text, max)}`;
}

export interface SectionContext {
	outline: Outline;
	materials: Materials;
	citations: CitationEntry[];
	/** Sections already written, by index. */
	written: Map<number, string>;
	/** The figures, each placed in its section by TheoremDesk. */
	figures?: DraftFigure[];
	mode?: DraftMode;
	/** Existing author-owned sections; never rewritten or auto-fixed. */
	authorSections?: Map<number, string>;
}

/** The messages for writing section `index`. */
export function sectionMessages(ctx: SectionContext, index: number): ChatMessage[] {
	const { outline, materials } = ctx;
	const section = outline.sections[index];
	const parts: string[] = [];
	parts.push(`# Paper: ${outline.title}`, '', outline.summary, '', '## All sections', '');
	const labels = sectionLabels(outline, ctx.authorSections);
	outline.sections.forEach((s, i) => parts.push(`${i + 1}. ${s.title} [${labels[i] || 'no label; refer by title in prose'}]${i === index ? '   <- write this one' : ''}`));
	parts.push('', 'TheoremDesk labels new sections as shown in brackets and keeps author sections\' existing labels. Refer to a labelled section only with Section~\\ref{<its label>}; refer to an unlabelled author section by its title in prose.');
	parts.push('', `## The section to write: ${index + 1}. ${section.title}`, '', `Purpose: ${section.purpose}`, '', 'Points, in order:', ...section.points.map((p) => `- ${p}`));
	if (isConclusion(outline, index)) {
		parts.push('', 'Conclusion: write three substantive short paragraphs, about 120 to 200 words in total. First synthesise the question, approach and main findings with their actual evidence status. Then explain the scope and limitations supported by the materials. End with implications or open questions already present in the outline or materials. Do not invent future experiments, new results or a need for Lean formalisation. Avoid repeating the abstract or padding the ending.');
	}
	if (section.subsections.length) {
		parts.push('', `Subsections: ${section.subsections.join('; ')}`);
	}

	// Its materials in full (within reason); the rest of the materials only by title.
	const used = new Set(section.uses);
	for (const r of outline.results) {
		if (r.materials.some((m) => used.has(m))) {
			r.materials.forEach((m) => used.add(m));
		}
	}
	const own = materials.items.filter((m) => used.has(m.id) && m.kind !== 'paper');
	if (own.length) {
		const each = Math.max(800, Math.floor(9000 / own.length));
		parts.push('', '## Materials for this section', '', ...own.map((m) => `${materialBlock(m, each)}\n`));
	}

	if (outline.results.length) {
		parts.push('', '## Results of the paper, with how each is supported', '', ...outline.results.map(resultLine));
		const earlier = [...ctx.written].filter(([i]) => i < index || (i !== index && ctx.authorSections?.has(i))).map(([, t]) => t).join('\n');
		const stated = (r: OutlineResult) => earlier.includes(`\\label{${r.label}}`);
		const here = outline.results.filter((r) => r.materials.some((m) => section.uses.includes(m)));
		const framing = isFraming(outline, index);
		if (framing) {
			parts.push('', 'This section frames the paper: describe the results in words and refer to them with \\ref; state none in an environment.');
		} else {
			const toState = here.filter((r) => !stated(r));
			const done = outline.results.filter(stated);
			if (toState.length) {
				parts.push('', `Results this section's materials support: ${toState.map((r) => r.label).join(', ')}. State a result in the section where the outline's points present it, and only once in the paper; elsewhere refer to it with \\ref.`);
			}
			if (done.length) {
				parts.push('', `Already stated in earlier sections, so not to be stated again here (refer to them with \\ref{<label>}): ${done.map((r) => r.label).join(', ')}.`);
			}
		}
	}

	parts.push(...figuresPrompt(ctx.figures ?? [], index));

	const papers = citationsFor(section, index, ctx.citations);
	parts.push('', '## Papers you may cite (key: authors, year, title; what to cite it for; abstract)', '');
	if (papers.length) {
		for (const c of papers) {
			parts.push(`- ${c.key}: ${c.authors.slice(0, 3).join(', ')}${c.authors.length > 3 ? ' et al.' : ''}, ${c.year || 'n.d.'}, "${c.title}". Cite for: ${c.use}. Abstract: ${cut(c.abstract.replace(/\s+/g, ' '), 300) || '(none)'}`);
		}
	} else {
		parts.push('(none: cite nothing)');
	}

	const before = [...ctx.written.entries()].filter(([i]) => i !== index).sort((a, b) => a[0] - b[0]);
	if (before.length) {
		parts.push('', '## Sections already written (their openings), for consistent notation and no repetition', '');
		for (const [i, tex] of before) {
			parts.push(`### ${i + 1}. ${outline.sections[i].title}`, sectionOpening(tex), '');
		}
	}
	parts.push('', `Write section ${index + 1}, "${section.title}", now.`);
	return [
		{ role: 'system', content: SECTION_SYSTEM[ctx.mode ?? 'math-physics'] },
		{ role: 'user', content: parts.join('\n') },
	];
}

// ---------------------------------------------------------------------------
// Reading the answer

/** The section's LaTeX from a reply: the latex code block, without anything that belongs to the whole document. */
export function extractSection(reply: string, title: string): string {
	const fences = [...reply.matchAll(/```(?:latex|tex)?[ \t]*\r?\n([\s\S]*?)(?:```|$)/gi)].map((m) => m[1]);
	let tex = (fences.find((f) => /\\section\*?\{/.test(f)) ?? fences[0] ?? reply).replace(/\r\n/g, '\n');
	// Anything before \begin{document}, and document-level commands and environments.
	const begin = tex.indexOf('\\begin{document}');
	if (begin >= 0) {
		tex = tex.slice(begin + '\\begin{document}'.length);
	}
	tex = tex
		.replace(/\\begin\{abstract\}[\s\S]*?\\end\{abstract\}/g, '')
		.replace(/^[ \t]*\\(documentclass|usepackage|title|author|affiliation|date|maketitle|bibliographystyle|bibliography|nocite)\b.*$\n?/gm, '')
		.replace(/\\end\{document\}/g, '')
		.trim();
	const first = tex.search(/\\section\*?\{/);
	if (first > 0) {
		tex = tex.slice(first);
	} else if (first < 0) {
		tex = `\\section{${title}}\n${tex}`;
	}
	return `${tex.trim()}\n`;
}

// ---------------------------------------------------------------------------
// The checks

export interface SectionCheck {
	tex: string;
	/** What the checks changed or want the author to look at: each a plain sentence. */
	changes: string[];
}

const stripComments = (tex: string) => tex.replace(/(^|[^\\])%.*$/gm, '$1');
/** The text with comments blanked out, keeping every position, for finding things to cut the original at. */
const maskComments = (tex: string) => tex.replace(/(^|[^\\])(%.*)$/gm, (_w, a: string, c: string) => a + ' '.repeat(c.length));

const LEAN_CLAIM = /formally verified|machine[- ]checked|formali[sz](?:e|es|ed|ing|ation)\b[^.;]{0,60}\bLean\b|\b(?:verified|proven|proved|checked) (?:in|with|by) Lean\b|\bin Lean 4\b|\bLean (?:theorem prover|proof assistant)\b[^.;]{0,40}\b(?:verif|prov|formali[sz])|\b(?:verif\w*|prov(?:en|ed|es|e|ing)|formali[sz]\w*)\b[^.;]{0,60}\b(?:in|within|with|using|by) (?:the )?Lean\b/i;
const LEAN_NEGATED = /\b(not|n't|never|nor|yet to be|remains? to be|to be|future|would|could|will|planned|incomplete|unproven|sorry)\b[^.;]{0,80}$/i;
// A direct absence qualifier belongs to this claim, not a later sentence.
const LEAN_ABSENT = /\b(?:without|no)(?:\s+(?:a|any|the|formal|rigorous))*\s*$/i;

/** Whether a line claims a Lean proof (honest wording such as "not yet proven in Lean" is not a claim). */
export function claimsLean(line: string): boolean {
	const code = stripComments(line);
	// Any one unnegated claim in the line counts.
	for (const m of code.matchAll(new RegExp(LEAN_CLAIM.source, 'gi'))) {
		const at = m.index ?? 0;
		const after = code.slice(at + m[0].length);
		if (!LEAN_NEGATED.test(code.slice(0, at)) && !LEAN_ABSENT.test(code.slice(0, at)) && !/^[^.;]{0,40}\b(future work|is planned|remains open|left open|in progress)\b/i.test(after)) {
			return true;
		}
	}
	return false;
}

const PROOF_CLAIM = /\b(?:prove[sdn]?|proving|proofs?)\b/gi;

/** The support that lets a paper say it proves something: a proof in Lean, in the text, or in the literature. */
const PROOF_SUPPORT: Evidence[] = ['proven_in_lean', 'argued', 'cited'];

/**
 * Sentences that say something is proven (not negated, not "remains to be
 * proven") when the results don't support it: no result of the paper is
 * proven in Lean, argued or cited, or its subject matches an unsupported
 * result. In mixed outlines an unidentified subject is flagged too.
 */
export function unsupportedProofs(text: string, results: OutlineResult[]): string[] {
	const canProve = results.some((r) => PROOF_SUPPORT.includes(r.evidence));
	// Match the subject conservatively in mixed-evidence outlines. A proof of
	// one result must not license calling every other result proven.
	const words = (s: string) => s.toLowerCase().match(/[a-z]{4,}/g)?.filter((w) => !/^(that|this|with|from|there|which|result|theorem|lemma|proposition|corollary|conjecture|computed|numerical|proven|proof|argued|cited)$/.test(w)) ?? [];
	const out: string[] = [];
	for (const sentence of stripComments(text).split(/(?<=[.!?;])\s+/)) {
		const claims = [...sentence.matchAll(PROOF_CLAIM)].some((m) => {
			const at = m.index ?? 0;
			const after = sentence.slice(at + m[0].length);
			return !LEAN_NEGATED.test(sentence.slice(0, at)) && !/^[^.;]{0,40}\b(remains? open|left open|future work|is planned|in progress|of concept)\b/i.test(after) && !/^\s*(?:is|are)\s+(?:not|left|missing|lacking|open)\b/i.test(after);
		});
		const subject = new Set(words(sentence));
		const mentioned = results.filter((r) => words(`${r.label} ${r.statement}`).some((w) => subject.has(w)));
		const unsupported = mentioned.some((r) => !PROOF_SUPPORT.includes(r.evidence));
		const ambiguous = results.some((r) => !PROOF_SUPPORT.includes(r.evidence)) && !mentioned.length;
		if (claims && (!canProve || unsupported || ambiguous)) {
			out.push(sentence.trim());
		}
	}
	return out;
}

/**
 * Remove citation keys that aren't in the bibliography's citation map; a
 * \cite left with no keys goes. A result's label cited by mistake becomes
 * a \ref to it.
 */
export function checkCitations(tex: string, keys: Set<string>, labels: Map<string, string> = new Map()): SectionCheck {
	const changes: string[] = [];
	const out = tex.replace(/(~|\s)?\\(cite[pt]?|citealp|citeauthor|citeyear)(\[[^\]]*\])?\{([^}]*)\}/g, (whole, space: string | undefined, cmd: string, opt: string | undefined, list: string) => {
		const all = list.split(',').map((k) => k.trim()).filter(Boolean);
		const good = all.filter((k) => keys.has(k));
		const refs = all.filter((k) => !keys.has(k) && labels.has(k));
		const bad = all.filter((k) => !keys.has(k) && !labels.has(k));
		if (bad.length) {
			changes.push(`Removed the citation${bad.length === 1 ? '' : 's'} ${bad.join(', ')}: not in the bibliography's reading list.`);
		}
		if (refs.length) {
			changes.push(`Changed \\cite to \\ref for ${refs.join(', ')}: ${refs.length === 1 ? "it's a result's label" : "they're results' labels"}.`);
		}
		const parts = [...(good.length ? [`\\${cmd}${opt ?? ''}{${good.join(',')}}`] : []), ...refs.map((r) => `(${labels.get(r)}~\\ref{${r}})`)];
		return parts.length ? `${space ?? ''}${parts.join(', ')}` : '';
	});
	return { tex: out, changes };
}

/**
 * The numbers in a text that a reader would check: decimals and values in
 * scientific notation (plain integers are mostly counts, years, section
 * numbers and exponents, and are left alone), by value whatever the format.
 */
export function numbersIn(text: string): number[] {
	const found = text.match(/-?\d+(?:\.\d+)?(?:\s*(?:e|E|\\times\s*10\^\{?|\\cdot\s*10\^\{?|×\s*10\^?)\s*[-−]?\d+\}?)?/g) || [];
	return found
		.map((n) => Number(n.replace(/−/g, '-').replace(/\s*(?:\\times\s*10\^\{?|\\cdot\s*10\^\{?|×\s*10\^?)\s*(-?\d+)\}?/, 'e$1').replace(/\s+/g, '')))
		.filter((n) => Number.isFinite(n) && Math.abs(n) > 0 && (Math.abs(n) < 1e-3 || !Number.isInteger(n)));
}

/** Whether `n` matches one of `known` within a relative tolerance (5%), ignoring sign. */
export function knownNumber(n: number, known: number[], tolerance = 0.05): boolean {
	return known.some((k) => Math.abs(Math.abs(n) - Math.abs(k)) <= tolerance * Math.max(Math.abs(n), Math.abs(k)));
}

/**
 * Mark numbers that match nothing the section may use, with a LaTeX comment
 * at the end of their line, for the author to check.
 */
export function checkNumbers(tex: string, known: number[]): SectionCheck {
	const changes: string[] = [];
	const lines = tex.split('\n');
	for (let i = 0; i < lines.length; i++) {
		const code = stripComments(lines[i])
			// 6.0\text{e-}10, 6.0\mathrm{e}{-10}: one number.
			.replace(/\\(?:text|mathrm)\{\s*[eE]\s*([-−+]?)\s*\}\s*\{?\s*([-−+]?\d+)\}?/g, 'e$1$2')
			.replace(/\\(label|ref|eqref|cref|Cref|cite[pt]?|includegraphics|texttt|url|href)(\[[^\]]*\])?\{[^}]*\}/g, ' ')
			// Commands go, except \times and \cdot, which join a value to its power of ten.
			.replace(/\\(?!times\b|cdot\b)[a-zA-Z]+\*?/g, ' ');
		const unknown = [...new Set(numbersIn(code).filter((n) => !knownNumber(n, known)))];
		if (unknown.length) {
			const shown = unknown.map((n) => String(n));
			lines[i] = `${lines[i].replace(/\s+$/, '')} % TheoremDesk: check this number (${shown.join(', ')}): it isn't in the materials`;
			changes.push(`Marked ${shown.join(', ')} for checking: ${unknown.length === 1 ? 'it matches' : 'they match'} no value in the materials.`);
		}
	}
	return { tex: lines.join('\n'), changes };
}

const THEOREM_ENVS = ['theorem', 'proposition', 'lemma', 'corollary', 'definition', 'conjecture', 'remark', 'result'];

/**
 * A result stated more than once in the section with its label: the first
 * statement stays, and later ones (with a proof right after them) are
 * removed, so the label is defined once and references go to one place.
 */
export function repeatedResults(tex: string, results: OutlineResult[]): SectionCheck {
	const known = new Set(results.map((r) => r.label));
	const env = new RegExp(`\\\\begin\\{(${THEOREM_ENVS.join('|')})\\*?\\}([\\s\\S]*?)\\\\end\\{\\1\\*?\\}([ \\t]*\\n?[ \\t]*\\\\label\\{[^}]+\\})?(\\s*\\\\begin\\{proof\\}[\\s\\S]*?\\\\end\\{proof\\})?`, 'g');
	const seen = new Set<string>();
	const removed: string[] = [];
	const out = tex.replace(env, (m, _kind: string, body: string, after?: string, proof?: string) => {
		const label = /\\label\{([^}]+)\}/.exec(body)?.[1] ?? /\\label\{([^}]+)\}/.exec(after ?? '')?.[1];
		if (!label || !known.has(label)) {
			return m;
		}
		if (!seen.has(label)) {
			seen.add(label);
			return m;
		}
		removed.push(proof ? `${label} (and its proof)` : label);
		return '';
	});
	const changes = removed.length ? [`Removed a second statement of ${removed.join(', ')} in this section: the first one stays, so the label is defined once. Check nothing the second one said is lost.`] : [];
	// The same label also on an equation or elsewhere: the statement keeps it, the others get their own.
	let text = removed.length ? out.replace(/\n{3,}/g, '\n\n') : out;
	const spans = [...text.matchAll(env)].map((m) => [m.index!, m.index! + m[0].length]);
	const renamed: string[] = [];
	for (const label of known) {
		const mark = `\\label{${label}}`;
		const at: number[] = [];
		for (let i = text.indexOf(mark); i >= 0; i = text.indexOf(mark, i + 1)) {
			at.push(i);
		}
		if (at.length < 2) {
			continue;
		}
		const keep = at.find((i) => spans.some(([a, b]) => i >= a && i < b)) ?? at[0];
		let n = 0;
		const names: string[] = [];
		text = text.replace(new RegExp(mark.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), (m, offset: number) => {
			if (offset === keep) {
				return m;
			}
			const name = `${label}-eq${++n}`;
			names.push(name);
			return `\\label{${name}}`;
		});
		renamed.push(`${label} (now ${names.join(', ')})`);
	}
	if (renamed.length) {
		changes.push(`Gave other uses of a result's label their own labels: ${renamed.join(', ')}. The result's statement keeps its label; check any \\ref meant for an equation.`);
	}
	return { tex: changes.length ? text : tex, changes };
}

/**
 * Proofs and Lean claims against the outline: a proof environment after a
 * conjectured result, and "formally verified" or "in Lean" wording when no
 * result is proven in Lean, are flagged with a comment for the author.
 */
export function checkProofs(tex: string, results: OutlineResult[]): SectionCheck {
	const changes: string[] = [];
	const evidence = new Map(results.map((r) => [r.label, r.evidence]));
	let out = tex;
	// Each theorem-like environment with its label, and whether a proof follows it.
	// The label may come just after \end{...}, where the local model sometimes puts it.
	const env = new RegExp(`\\\\begin\\{(${THEOREM_ENVS.join('|')})\\*?\\}([\\s\\S]*?)\\\\end\\{\\1\\*?\\}(\\s*\\\\label\\{[^}]+\\})?(\\s*\\\\begin\\{proof\\})?`, 'g');
	const flagged: string[] = [];
	for (const m of tex.matchAll(env)) {
		const label = /\\label\{([^}]+)\}/.exec(m[2])?.[1] ?? /\\label\{([^}]+)\}/.exec(m[3] ?? '')?.[1];
		if (label && evidence.get(label) === 'conjectured' && /^(theorem|proposition|lemma|corollary|result|conjecture)$/.test(m[1]) && (m[4] || m[1] !== 'conjecture')) {
			// It becomes the conjecture it is; a proof after it becomes a heuristic
			// argument, so the reasoning stays but the paper doesn't claim a proof.
			const star = /^\\begin\{[a-z]+(\*?)\}/.exec(m[0])?.[1] ?? '';
			const start = m.index ?? 0;
			const proofEnd = m[4] ? tex.indexOf('\\end{proof}', start + m[0].length) : -1;
			const original = tex.slice(start, proofEnd >= 0 ? proofEnd + '\\end{proof}'.length : start + m[0].length);
			let fixed = original.replace(`\\begin{${m[1]}${star}}`, `\\begin{conjecture${star}}`).replace(`\\end{${m[1]}${star}}`, `\\end{conjecture${star}}`);
			if (proofEnd >= 0) {
				fixed = fixed.replace(/\\begin\{proof\}(\[[^\]]*\])?/, '\\par\\noindent\\emph{Heuristic argument.}').replace(/\\end\{proof\}$/, '\\par');
			}
			out = out.replace(original, fixed);
			const what = [m[1] !== 'conjecture' ? `stated it as a ${m[1]}` : '', proofEnd >= 0 ? 'gave it a proof (now a heuristic argument: check it)' : ''].filter(Boolean).join(' and ') || 'gave it a proof';
			changes.push(`Made ${label} a conjecture: the outline has it conjectured, and the section ${what}.`);
		} else if (label && evidence.get(label) === 'conjectured' && (m[4] || m[1] !== 'conjecture')) {
			flagged.push(label);
			changes.push(
				m[4]
					? `${label} is conjectured in the outline, but the section gives it a proof: check it, or mark the result established in the outline.`
					: `${label} is conjectured in the outline, but the section states it as a ${m[1]}: check the wording.`,
			);
		}
	}
	for (const label of flagged) {
		out = out.replace(`\\label{${label}}`, `\\label{${label}} % TheoremDesk: conjectured in the outline; check this is not presented as proven`);
	}
	const lean = results.some((r) => r.evidence === 'proven_in_lean');
	if (!lean) {
		const lines = out.split('\n');
		lines.forEach((line, i) => {
			if (claimsLean(line)) {
				lines[i] = `${line} % TheoremDesk: no result is proven in Lean; check this claim`;
				changes.push('The section says something is proven or verified in Lean, but no result in the outline is: flagged.');
			}
		});
		out = lines.join('\n');
	}
	return { tex: out, changes };
}

/**
 * Whether environments, braces and display maths balance. Returns the
 * first problem, as a sentence for the model, or undefined.
 */
export function latexProblem(tex: string): string | undefined {
	const code = stripComments(tex).replace(/\\verb(.)[\s\S]*?\1/g, '');
	const stack: { name: string; line: number }[] = [];
	const lineAt = (i: number) => code.slice(0, i).split('\n').length;
	for (const m of code.matchAll(/\\(begin|end)\{([^}]+)\}/g)) {
		const name = m[2].trim();
		if (m[1] === 'begin') {
			stack.push({ name, line: lineAt(m.index ?? 0) });
		} else {
			const top = stack.pop();
			if (!top) {
				return `\\end{${name}} on line ${lineAt(m.index ?? 0)} has no matching \\begin{${name}}.`;
			}
			if (top.name !== name) {
				return `\\begin{${top.name}} on line ${top.line} is closed by \\end{${name}} on line ${lineAt(m.index ?? 0)}.`;
			}
		}
	}
	if (stack.length) {
		const top = stack[stack.length - 1];
		return `\\begin{${top.name}} on line ${top.line} is never closed with \\end{${top.name}}.`;
	}
	let depth = 0;
	const plain = code.replace(/\\[{}]/g, '');
	for (let i = 0; i < plain.length; i++) {
		if (plain[i] === '\\' && plain[i + 1] === '\\') {
			i++;
		} else if (plain[i] === '{') {
			depth++;
		} else if (plain[i] === '}') {
			depth--;
			if (depth < 0) {
				return `There is a } on line ${lineAt(i)} with no matching {.`;
			}
		}
	}
	if (depth > 0) {
		return `There ${depth === 1 ? 'is a { that is' : `are ${depth} { that are`} never closed with }.`;
	}
	const opens = (code.match(/\\\[/g) || []).length;
	const closes = (code.match(/\\\]/g) || []).length;
	if (opens !== closes) {
		return `Display maths doesn't balance: ${opens} \\[ and ${closes} \\].`;
	}
	const dollars = (code.replace(/\\\$/g, '').match(/\$/g) || []).length;
	if (dollars % 2) {
		return 'Inline maths doesn\'t balance: an odd number of $ signs.';
	}
	return undefined;
}

const MATH_ENVS = /^(equation|align|gather|multline|alignat|eqnarray|math|displaymath|flalign)\*?$/;
/** Commands whose braced argument is a name, not text: underscores there are fine. */
const NAME_ARGS = /^(label|ref|eqref|cref|Cref|autoref|pageref|cite[pt]?|citealp|citeauthor|citeyear|nocite|url|href|includegraphics|input|include|detokenize|leanref|generated|generatedfigure|begin|end|bibliography|bibliographystyle|newcommand|renewcommand|providecommand|texttt|verb)$/;

/**
 * Escape underscores in text (outside maths and outside name arguments
 * such as \label{...}), which pdflatex rejects with "Missing $ inserted".
 */
export function escapeTextUnderscores(tex: string): string {
	let out = '';
	let math: string | undefined; // the closing delimiter while in maths
	const envMath: string[] = [];
	for (let i = 0; i < tex.length; i++) {
		const c = tex[i];
		if (c === '%' && tex[i - 1] !== '\\') {
			const end = tex.indexOf('\n', i);
			const stop = end < 0 ? tex.length : end;
			out += tex.slice(i, stop);
			i = stop - 1;
			continue;
		}
		if (c === '\\') {
			const name = /^\\([a-zA-Z]+\*?|.)/.exec(tex.slice(i))![1];
			if (!math && !envMath.length && (name === '(' || name === '[')) {
				math = name === '(' ? '\\)' : '\\]';
			} else if (math && `\\${name}` === math) {
				math = undefined;
			} else if (name === 'begin' || name === 'end') {
				const env = /^\{([^}]*)\}/.exec(tex.slice(i + name.length + 1))?.[1] ?? '';
				if (MATH_ENVS.test(env)) {
					if (name === 'begin') {
						envMath.push(env);
					} else {
						envMath.pop();
					}
				}
			}
			out += `\\${name}`;
			i += name.length;
			// A name argument is copied as it is.
			// (\generated and \generatedfigure take two: a file and a notebook.)
			for (let group = 0, groups = /^generated(figure)?$/.test(name) ? 2 : 1; group < groups && NAME_ARGS.test(name.replace(/\*$/, '')); group++) {
				let j = i + 1;
				while (group === 0 && tex[j] === '[') {
					const close = tex.indexOf(']', j);
					if (close < 0) {
						break;
					}
					j = close + 1;
				}
				if (tex[j] === '{') {
					let depth = 0;
					let k = j;
					for (; k < tex.length; k++) {
						if (tex[k] === '{' && tex[k - 1] !== '\\') {
							depth++;
						} else if (tex[k] === '}' && tex[k - 1] !== '\\') {
							depth--;
							if (depth === 0) {
								break;
							}
						}
					}
					out += tex.slice(i + 1, k + 1);
					i = k;
				}
			}
			continue;
		}
		if (c === '$' && !envMath.length) {
			if (tex[i + 1] === '$') {
				math = math === '$$' ? undefined : math ?? '$$';
				out += '$$';
				i++;
				continue;
			}
			math = math === '$' ? undefined : math ?? '$';
			out += c;
			continue;
		}
		out += c === '_' && !math && !envMath.length ? '\\_' : c;
	}
	return out;
}

/** References with cleveref or hyperref commands the preamble doesn't load, as plain \ref. */
export function plainRefs(preamble: string, body: string): { body: string; changed: boolean } {
	const code = stripComments(preamble);
	let out = body;
	if (!/\\usepackage(\[[^\]]*\])?\{[^}]*\bcleveref\b/.test(code)) {
		out = out.replace(/\\[cC]ref\{/g, '\\ref{');
	}
	if (!/\\usepackage(\[[^\]]*\])?\{[^}]*\bhyperref\b/.test(code)) {
		out = out.replace(/\\autoref\{/g, '\\ref{');
	}
	return { body: out, changed: out !== body };
}

/**
 * Small fixes that are safe to make without asking: underscores in
 * \texttt{...}; align (and similar) wrapped in equation, which LaTeX
 * rejects; and identifier-like optional arguments on result environments
 * ([numerical_result]), which would print as the result's name.
 */
export function tidyLatex(tex: string): string {
	const fixed = tex
		.replace(/\\texttt\{([^{}]*)\}/g, (_w, inner: string) => `\\texttt{${inner.replace(/(^|[^\\])_/g, '$1\\_').replace(/(^|[^\\])_/g, '$1\\_')}}`)
		.replace(/\\begin\{equation\*?\}(\s*(?:\\label\{[^}]*\}\s*)?)\\begin\{(align|gather|multline|alignat|eqnarray)(\*?)\}([\s\S]*?)\\end\{\2\3\}\s*\\end\{equation\*?\}/g, (_w, label: string, env: string, star: string, inner: string) => {
			const l = /\\label\{[^}]*\}/.exec(label)?.[0] ?? '';
			return `\\begin{${env}${star}}${l ? `${l}\n` : ''}${inner}\\end{${env}${star}}`;
		})
		.replace(new RegExp(`(\\\\begin\\{(?:${[...THEOREM_ENVS, 'result'].join('|')})\\*?\\})\\[[A-Za-z]+(?:_[A-Za-z]+)+\\]`, 'g'), '$1');
	return escapeTextUnderscores(fixed);
}

/** The numbers section `index` may use: its materials, the results, the outline's summary and the cited abstracts. */
export function knownNumbers(ctx: SectionContext, index: number): number[] {
	const o = ctx.outline;
	const texts = [o.summary, ...o.results.map((r) => r.statement), ...ctx.materials.items.filter((m) => m.kind !== 'paper').map((m) => m.text), ...citationsFor(o.sections[index], index, ctx.citations).map((c) => c.abstract)];
	return numbersIn(texts.join('\n'));
}

/** How a result of this kind is named in the text ("Theorem 2"). */
export const resultName = (kind: string) => THEOREM_NAMES[kind] ?? 'Result';

/** All the checks on a section, in order. */
export function checkSection(tex: string, ctx: SectionContext, index: number): SectionCheck & { problem?: string } {
	const keys = new Set(ctx.citations.map((c) => c.key));
	const a = checkCitations(tidyLatex(tex), keys, new Map([...ctx.outline.results.map((r) => [r.label, resultName(r.kind)] as [string, string]), ...(ctx.figures ?? []).map((f) => [f.label, 'Figure'] as [string, string])]));
	const twice = repeatedResults(a.tex, ctx.outline.results);
	const b = checkNumbers(twice.tex, knownNumbers(ctx, index));
	const c = checkProofs(b.tex, ctx.outline.results);
	const r = restatedResults(c.tex, ctx, index);
	const d = sectionRefs(r.tex, ctx, index);
	// Last, so that the figures (the author's environments, verbatim) go through none of the checks above.
	const e = placeFigures(d.tex, ctx.figures ?? [], index);
	return { tex: e.tex, changes: [...a.changes, ...twice.changes, ...b.changes, ...c.changes, ...r.changes, ...d.changes, ...e.changes, ...missingResults(e.tex, ctx, index)], problem: latexProblem(e.tex) };
}

/** New section labels are unique; author headings keep their actual label (or none). */
export function sectionLabels(outline: Outline, authorSections?: ReadonlyMap<number, string>): string[] {
	const actual = new Map([...authorSections ?? []].map(([i, tex]) => [i, /\\section\*?(?:\[[^\]]*\])?\{(?:[^{}]|\{[^{}]*\})*\}\s*\\label\{([^}]+)\}/.exec(maskComments(tex))?.[1] ?? '']));
	const seen = new Set([...actual.values()].filter(Boolean));
	return outline.sections.map((s, i) => {
		if (actual.has(i)) { return actual.get(i)!; }
		let label = `sec:${sectionSlug(s.title) || i + 1}`;
		let suffix = i + 1;
		while (seen.has(label)) { label = `sec:${sectionSlug(s.title) || i + 1}-${suffix++}`; }
		seen.add(label);
		return label;
	});
}

const TITLE_STOP = new Set(['the', 'and', 'for', 'with', 'from', 'section', 'sec']);
const titleWords = (s: string) => new Set(s.toLowerCase().replace(/^sec:/, '').split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !TITLE_STOP.has(w)));

/**
 * The section's heading gets its label, and a reference to a section label
 * that doesn't exist (the model guesses them) goes to the section whose
 * title it names, or is flagged.
 */
export function sectionRefs(tex: string, ctx: SectionContext, index: number): SectionCheck {
	const labels = sectionLabels(ctx.outline, ctx.authorSections);
	const changes: string[] = [];
	let renamed: string | undefined;
	let out = tex.replace(/(\\section\*?\{(?:[^{}]|\{[^{}]*\})*\})(?:[ \t]*\n?[ \t]*\\label\{([^}]*)\})?/, (_m, head: string, given?: string) => {
		if (given && given !== labels[index] && !given.startsWith('sec:')) {
			return `${head}\\label{${labels[index]}}\\label{${given}}`;
		}
		renamed = given && given !== labels[index] ? given : undefined;
		return `${head}\\label{${labels[index]}}`;
	});
	if (renamed) {
		out = out.split(`{${renamed}}`).join(`{${labels[index]}}`);
	}
	const defined = new Set([...labels, ...[...`${out}\n${[...ctx.written.values()].join('\n')}`.matchAll(/\\label\{([^}]+)\}/g)].map((m) => m[1])]);
	const titles = ctx.outline.sections.map((s) => titleWords(s.title));
	const mapped: string[] = [];
	const unknown = new Set<string>();
	out = out.replace(/\\(ref|cref|Cref|autoref|nameref)\{(sec:[^}]+)\}/g, (m, cmd: string, label: string) => {
		if (defined.has(label)) {
			return m;
		}
		const words = titleWords(label);
		const scores = titles.map((t) => [...words].filter((w) => t.has(w)).length);
		const best = Math.max(0, ...scores);
		const at = scores.indexOf(best);
		if (best > 0 && scores.lastIndexOf(best) === at && at !== index && labels[at]) {
			mapped.push(`${label} → ${labels[at]}`);
			return `\\${cmd}{${labels[at]}}`;
		}
		unknown.add(label);
		return m;
	});
	if (mapped.length) {
		changes.push(`Pointed section references at the sections' labels: ${mapped.join(', ')}.`);
	}
	if (unknown.size) {
		out = out
			.split('\n')
			.map((line) => {
				const here = [...unknown].filter((l) => line.includes(`{${l}}`));
				return here.length && !line.trimStart().startsWith('%') ? `${line} % TheoremDesk: no section is labelled ${here.join(', ')}` : line;
			})
			.join('\n');
		changes.push(`Refers to ${unknown.size === 1 ? 'a section label' : 'section labels'} that no section has: ${[...unknown].join(', ')}. Point ${unknown.size === 1 ? 'it' : 'them'} at the right section.`);
	}
	return { tex: out, changes };
}

/** A result an earlier section already labelled keeps that label; the restatement here gets a different one. */
function restatedResults(tex: string, ctx: SectionContext, index: number): SectionCheck {
	const earlier = [...ctx.written].filter(([i]) => i < index || (i !== index && ctx.authorSections?.has(i))).map(([, t]) => t).join('\n');
	const again = ctx.outline.results.filter((r) => earlier.includes(`\\label{${r.label}}`) && tex.includes(`\\label{${r.label}}`)).map((r) => r.label);
	let out = tex;
	for (const label of again) {
		out = out.split(`\\label{${label}}`).join(`\\label{${label}-again}`);
	}
	return { tex: out, changes: again.length ? [`Stated again although an earlier section states ${again.length === 1 ? 'it' : 'them'}: ${again.join(', ')}. Relabelled here so references go to the first statement; remove the restatement or refer to it with \\ref.`] : [] };
}

/** Results this section's materials support that no section states with their label yet. */
export function missingLabels(tex: string, ctx: SectionContext, index: number): OutlineResult[] {
	const section = ctx.outline.sections[index];
	if (!section || isFraming(ctx.outline, index)) {
		return [];
	}
	const elsewhere = [...ctx.written].filter(([i]) => i !== index).map(([, t]) => t).join('\n');
	return ctx.outline.results
		.filter((r) => r.materials.some((m) => section.uses.includes(m)))
		.filter((r) => !tex.includes(`\\label{${r.label}}`) && !elsewhere.includes(`\\label{${r.label}}`));
}

function missingResults(tex: string, ctx: SectionContext, index: number): string[] {
	const missing = missingLabels(tex, ctx, index).map((r) => r.label);
	const seen = new Set<string>();
	const twice = new Set<string>();
	for (const m of tex.matchAll(/\\label\{([^}]+)\}/g)) {
		(seen.has(m[1]) ? twice : seen).add(m[1]);
	}
	const notes = twice.size ? [`Labelled more than once: ${[...twice].join(', ')}. Keep one, so that references to it are unambiguous.`] : [];
	return notes.concat(missing.length ? [`Not stated with its label in any section yet: ${missing.join(', ')}. Check that the section presents ${missing.length === 1 ? 'it' : 'them'}.`] : []);
}

// ---------------------------------------------------------------------------
// Writing

export interface WrittenSection {
	index: number;
	title: string;
	tex: string;
	changes: string[];
	/** A LaTeX problem that remained after the retry. */
	problem?: string;
}

/** How many lines checkProofs flagged as claiming a Lean proof. */
const leanFlags = (tex: string) => (tex.match(/% TheoremDesk: no result is proven in Lean/g) ?? []).length;

const chatOptions = (signal?: AbortSignal, maxTokens = 3500) => ({ temperature: 0.3, thinking: false, maxTokens, signal });

/** Write one section, check it, and retry once with the problem if its LaTeX doesn't balance. */
export async function writeSection(model: JsonModel, ctx: SectionContext, index: number, signal?: AbortSignal): Promise<WrittenSection> {
	const title = ctx.outline.sections[index].title;
	const author = ctx.authorSections?.get(index);
	if (author !== undefined) {
		return { index, title, tex: author, changes: ['Kept the existing author section unchanged. Review any missing outline points yourself.'], problem: latexProblem(author) };
	}
	const messages = sectionMessages(ctx, index);
	// The introduction and conclusion are shorter; a cap also stops a runaway answer sooner.
	const max = isFraming(ctx.outline, index) ? 2000 : 3500;
	const first = await model.chat(messages, chatOptions(signal, max));
	let check = checkSection(extractSection(first.content, title), ctx, index);
	const changes = [...check.changes];
	if (check.problem || first.finishReason === 'length') {
		const cutOff = first.finishReason === 'length';
		const why = cutOff ? 'The answer was too long and was cut off before the section ended.' : check.problem!;
		// A runaway answer isn't sent back (it would fill the context); a short one is, with its problem.
		const retry = await model.chat(
			cutOff
				? [...messages.slice(0, -1), { role: 'user', content: `${messages[messages.length - 1].content}\n\nKeep it concise: at most ${max === 2000 ? 4 : 6} paragraphs. An earlier answer was too long.` }]
				: [...messages, { role: 'assistant', content: first.content }, { role: 'user', content: `That LaTeX has a problem: ${why} Write the whole section again, correctly, in one \`\`\`latex code block.` }],
			chatOptions(signal, max),
		);
		const again = checkSection(extractSection(retry.content, title), ctx, index);
		if (!again.problem || check.problem) {
			changes.length = 0;
			changes.push(`Rewritten once: ${why}`, ...again.changes);
			check = again;
		}
	} else {
		// The local model sometimes describes its results in prose without
		// their environments and labels, or says something is proven in Lean
		// when nothing is, or never refers to its figures; ask once to put that right.
		const figs = ctx.figures ?? [];
		const missing = missingLabels(check.tex, ctx, index);
		const lean = leanFlags(check.tex);
		const unref = unreferencedFigures(check.tex, figs, index);
		const thin = Number(thinConclusion(check.tex, ctx.outline, index));
		if (missing.length || lean || unref.length || thin) {
			const asks: string[] = [];
			if (missing.length) {
				const list = missing.map((r) => `- ${r.label} (${r.kind}; ${SUPPORT_WORDS[r.evidence]}): ${r.statement}`).join('\n');
				asks.push(`It does not state these results with their labels:\n${list}\nState each of them in its environment (a numerical result in a result environment) followed by \\label{<its label>}, as rule 4 says.`);
			}
			if (lean) {
				asks.push('It says something is formalised, verified or proven in Lean, but no result of this paper is proven in Lean. Say nothing of the kind; describe each result as it is supported.');
			}
			if (unref.length) {
				const list = unref.map((f) => `- ${f.label}: ${f.caption || f.objective || ''}`).join('\n');
				asks.push(`It never refers to ${unref.length === 1 ? 'this figure, which goes in this section' : 'these figures, which go in this section'}:\n${list}\nRefer to ${unref.length === 1 ? 'it' : 'each'} in the paragraph it supports with Figure~\\ref{<label>}, saying only what its caption says it shows. Still write no figure environment.`);
			}
			if (thin) { asks.push('The conclusion is too short. Write three substantive paragraphs and at least 120 words: synthesise the supported findings, explain their actual scope and limitations, then discuss only implications or open questions supported by the materials. Add no invented claims or filler.'); }
			const retry = await model.chat(
				[...messages, { role: 'assistant', content: first.content }, { role: 'user', content: `That section has ${asks.length === 1 ? 'a problem' : 'problems'}:\n\n${asks.join('\n\n')}\n\nWrite the whole section again, in one \`\`\`latex code block.` }],
				chatOptions(signal, max),
			);
			const again = checkSection(extractSection(retry.content, title), ctx, index);
			const missingAgain = missingLabels(again.tex, ctx, index).length;
			const leanAgain = leanFlags(again.tex);
			const unrefAgain = unreferencedFigures(again.tex, figs, index).length;
			const thinAgain = Number(thinConclusion(again.tex, ctx.outline, index));
			if (!again.problem && missingAgain <= missing.length && leanAgain <= lean && unrefAgain <= unref.length
				&& thinAgain <= thin && (missingAgain < missing.length || leanAgain < lean || unrefAgain < unref.length || thinAgain < thin)) {
				const why = [missing.length ? `it left out ${missing.map((r) => r.label).join(', ')}` : '', lean ? 'it claimed a Lean proof' : '', unref.length ? `it didn't refer to ${unref.map((f) => f.label).join(', ')}` : '', thin ? 'the conclusion was too short' : ''].filter(Boolean).join(', and ');
				changes.length = 0;
				changes.push(`Rewritten once: ${why}.`, ...again.changes);
				check = again;
			}
		}
	}
	if (thinConclusion(check.tex, ctx.outline, index)) { changes.push('The conclusion is still shorter than three substantive paragraphs and 120 words: review its synthesis, scope and limitations.'); }
	return { index, title, tex: check.tex, changes, problem: check.problem };
}

/** Ask the model to fix a section that doesn't compile, and check the fix. */
export async function fixSection(model: JsonModel, ctx: SectionContext, index: number, tex: string, error: string, signal?: AbortSignal): Promise<WrittenSection> {
	const title = ctx.outline.sections[index].title;
	const messages: ChatMessage[] = [
		{ role: 'system', content: SECTION_SYSTEM[ctx.mode ?? 'math-physics'] },
		{ role: 'user', content: `This section of the paper "${ctx.outline.title}" does not compile with pdflatex. The error:\n\n${error}\n\nThe section:\n\n\`\`\`latex\n${tex}\`\`\`\n\nFix the error and change nothing else. Answer with the whole corrected section in one \`\`\`latex code block.` },
	];
	const reply = await model.chat(messages, chatOptions(signal));
	const check = checkSection(extractSection(reply.content, title), ctx, index);
	return { index, title, tex: check.tex, changes: [`Fixed for pdflatex: ${error.split('\n')[0]}`, ...check.changes], problem: check.problem };
}

/** A short abstract from the outline's summary and the sections' openings: plain text, no citations. */
export async function writeAbstract(model: JsonModel, ctx: SectionContext, signal?: AbortSignal): Promise<SectionCheck> {
	const o = ctx.outline;
	const openings = [...ctx.written.entries()].sort((a, b) => a[0] - b[0]).map(([i, tex]) => `### ${o.sections[i]?.title ?? 'Preserved author section'}\n${sectionOpening(tex, 500)}`);
	const messages: ChatMessage[] = [
			{ role: 'system', content: 'You write the abstract of a mathematics or physics paper: one paragraph of 4 to 6 sentences saying what is studied, how, and the main results, each described as it is supported (proven in Lean, computed, numerical or conjectured). Say that something is proven or formalised in Lean only if its support is "proven in Lean". Say that a result is proven only if its support is proven in Lean, argued in the text or from the literature: a computed result is derived or computed, a numerical one is found or checked numerically, and a conjecture is conjectured. Use only facts and numbers from what you are given. No citations, no \\begin{abstract}, no headings. Inline maths in $...$ is fine. Answer with the paragraph only.' },
			{ role: 'user', content: `Title: ${o.title}\n\nSummary: ${o.summary}\n\nResults:\n${o.results.map(resultLine).join('\n')}\n\nThe sections:\n\n${openings.join('\n\n')}` },
	];
	const options = { temperature: 0.3, thinking: false, maxTokens: 600, signal };
	const noLean = !o.results.some((r) => r.evidence === 'proven_in_lean');
	const leanClaims = (t: string) => (noLean && claimsLean(t) ? 1 : 0);
	const proofClaims = (t: string) => unsupportedProofs(t, o.results).length;
	let reply = await model.chat(messages, options);
	let rewritten: string[] = [];
	// The abstract is what's read first: a false Lean or proof claim there is asked for again, not just flagged.
	const lean = leanClaims(reply.content);
	const proofs = proofClaims(reply.content);
	if (lean || proofs) {
		const asks: string[] = [];
		if (lean) {
			asks.push('No result of this paper is proven in Lean, so the abstract must not say that anything is formalised, verified or proven in Lean or the Lean theorem prover.');
		}
		if (proofs) {
			asks.push(`It says something is proven, but ${o.results.some((r) => PROOF_SUPPORT.includes(r.evidence)) ? 'that result is not' : 'no result of this paper is'}: ${unsupportedProofs(reply.content, o.results).map((s) => `"${s}"`).join(' ')} Say "computed", "derived symbolically", "found numerically" or "conjectured" as each result's support says, and say "prove" only of a result proven in Lean, argued in the text or from the literature.`);
		}
		const retry = await model.chat(
			[...messages, { role: 'assistant', content: reply.content }, { role: 'user', content: `${asks.join(' ')} Describe each result as it is supported. Write the abstract again; answer with the paragraph only.` }],
			options,
		);
		const leanAgain = leanClaims(retry.content);
		const proofsAgain = proofClaims(retry.content);
		if (leanAgain <= lean && proofsAgain <= proofs && (leanAgain < lean || proofsAgain < proofs)) {
			reply = retry;
			rewritten = [lean ? 'proven or formalised in Lean' : '', proofs ? 'proven' : ''].filter(Boolean);
		}
	}
	let text = reply.content.replace(/```(?:latex|tex)?/g, '').replace(/\\(begin|end)\{abstract\}/g, '').replace(/^\s*(\*\*|#+\s*)?abstract:?(\*\*)?:?\s*/i, '').trim();
	const cites = checkCitations(text, new Set());
	text = escapeTextUnderscores(cites.tex.replace(/\n\s*\n/g, ' '));
	const known = numbersIn([o.summary, ...o.results.map((r) => r.statement), ...ctx.materials.items.filter((m) => m.kind !== 'paper').map((m) => m.text)].join('\n'));
	const numbers = checkNumbers(text, known);
	const changes = [...(rewritten.length ? [`Rewrote the abstract once: it said something is ${rewritten.join(', and ')}, but the results don't support that.`] : []), ...(cites.changes.length ? ['Removed citations from the abstract.'] : []), ...numbers.changes];
	let tex = numbers.tex;
	if (noLean && claimsLean(tex)) {
		tex = `${tex} % TheoremDesk: no result is proven in Lean; check this claim`;
		changes.push('The abstract says something is proven or verified in Lean, but no result in the outline is: flagged.');
	}
	const unsupported = unsupportedProofs(tex, o.results);
	if (unsupported.length && !(noLean && claimsLean(tex))) {
		tex = `${tex} % TheoremDesk: says something is proven that the results don't support; check the wording`;
		changes.push(`The abstract says something is proven that the results don't support: ${unsupported.map((s) => `"${s}"`).join(' ')} Flagged.`);
	}
	return { tex, changes };
}

// ---------------------------------------------------------------------------
// Assembling the manuscript

export const sectionSlug = (title: string) =>
	title
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 40) || 'section';

export const sectionFileName = (index: number, title: string) => `${String(index + 1).padStart(2, '0')}-${sectionSlug(title)}.tex`;

/** The header line a saved section starts with: which outline section it is, so a changed outline isn't mixed up with old sections. */
export const sectionHeader = (title: string) => `% TheoremDesk draft section: ${title.replace(/\s+/g, ' ')}\n`;

/** A saved section's text, if it was written for this title. */
export function savedSection(text: string | undefined, title: string): string | undefined {
	const end = text?.indexOf('\n') ?? -1;
	if (!text || end < 0 || text.slice(0, end).replace(/\r$/, '') !== sectionHeader(title).slice(0, -1)) {
		return undefined;
	}
	return text.slice(end + 1);
}

const THEOREM_NAMES: Record<string, string> = { theorem: 'Theorem', proposition: 'Proposition', lemma: 'Lemma', corollary: 'Corollary', conjecture: 'Conjecture', definition: 'Definition', remark: 'Remark', result: 'Result' };

/** What the preamble needs for the sections' theorem and proof environments, or '' if it has it. */
export function theoremPreamble(preamble: string, body: string): string {
	const code = stripComments(preamble);
	const used = THEOREM_ENVS.filter((e) => new RegExp(`\\\\begin\\{${e}\\*?\\}`).test(body));
	const needsProof = /\\begin\{proof\}/.test(body);
	const defined = (e: string) => new RegExp(`\\\\(newtheorem\\*?|declaretheorem)(\\[[^\\]]*\\])?\\{${e}\\}`).test(code);
	const missing = used.filter((e) => !defined(e));
	const hasAmsthm = /\\usepackage(\[[^\]]*\])?\{[^}]*\b(amsthm|ntheorem)\b[^}]*\}/.test(code);
	if (!missing.length && (!needsProof || hasAmsthm || /\\newenvironment\{proof\}/.test(code))) {
		return '';
	}
	const lines = ['% Added by TheoremDesk for the drafted sections.'];
	if (!hasAmsthm) {
		lines.push('\\usepackage{amsthm}');
	}
	const plain = missing.filter((e) => e !== 'definition' && e !== 'remark');
	const styled = missing.filter((e) => e === 'definition' || e === 'remark');
	// Number them together, in one sequence, as most journals do.
	const shared = defined('theorem') ? 'theorem' : plain.includes('theorem') ? 'theorem' : plain[0] ?? styled[0];
	const order = [...plain.sort((a, b) => (a === shared ? -1 : b === shared ? 1 : 0))];
	for (const e of order) {
		lines.push(e === shared && !defined(e) ? `\\newtheorem{${e}}{${THEOREM_NAMES[e]}}` : `\\newtheorem{${e}}[${shared}]{${THEOREM_NAMES[e]}}`);
	}
	if (styled.length) {
		lines.push('\\theoremstyle{definition}');
		for (const e of styled) {
			lines.push(e === shared && !defined(e) ? `\\newtheorem{${e}}{${THEOREM_NAMES[e]}}` : `\\newtheorem{${e}}[${shared}]{${THEOREM_NAMES[e]}}`);
		}
	}
	return `${lines.join('\n')}\n`;
}

export interface Assembled {
	text: string;
	/** The 1-based line each section starts on, and how many lines it has, for mapping compile errors. */
	spans: { index: number; start: number; lines: number }[];
	notes: string[];
}

/**
 * The manuscript with the drafted sections: the preamble, title and author
 * block are kept; the abstract's text is replaced (when one is given); the
 * body from the first \section after the abstract up to the first \nocite,
 * \bibliographystyle, \bibliography or \end{document} is replaced by the
 * sections; the rest (the bibliography) is kept.
 */
export function assembleManuscript(main: string, sections: { index: number; tex: string }[], abstract?: string, protectedSections: ReadonlySet<number> = new Set()): Assembled {
	const notes: string[] = [];
	const src = main.replace(/\r\n/g, '\n');
	const masked = maskComments(src);
	const begin = masked.indexOf('\\begin{document}');
	if (begin < 0) {
		throw new Error('the manuscript has no \\begin{document}');
	}
	let preamble = src.slice(0, begin);
	let rest = src.slice(begin);
	const restMasked = masked.slice(begin);

	// Where the body starts: after the abstract and \maketitle, at the first \section.
	const after = Math.max(
		...[/\\end\{abstract\}/, /\\maketitle/, /\\begin\{document\}/].map((re) => {
			const m = re.exec(restMasked);
			return m ? (m.index ?? 0) + m[0].length : -1;
		}),
	);
	const endMatch = /\\(nocite|bibliographystyle|bibliography|printbibliography|appendix)\b|\\begin\{thebibliography\}|\\end\{document\}/.exec(restMasked.slice(after));
	const end = endMatch ? after + (endMatch.index ?? 0) : rest.length;
	const sec = /\\section\*?\{/.exec(restMasked.slice(after, end));
	const start = sec ? after + (sec.index ?? 0) : end;
	if (!sec) {
		notes.push('The manuscript had no sections after its abstract; the drafted sections were added before the bibliography.');
	}
	let head = rest.slice(0, start);
	const tail = rest.slice(end);

	if (abstract !== undefined) {
		const re = /(\\begin\{abstract\})[\s\S]*?(\\end\{abstract\})/;
		if (re.test(head)) {
			head = head.replace(re, (_w, a: string, b: string) => `${a}\n${abstract.trim()}\n${b}`);
		} else {
			notes.push('The manuscript has no abstract environment, so the drafted abstract was not added.');
		}
	}

	let refsChanged = false;
	const ordered = [...sections]
		.sort((a, b) => a.index - b.index)
		.map((s) => {
			if (protectedSections.has(s.index)) { return s; }
			const p = plainRefs(preamble, s.tex);
			refsChanged ||= p.changed;
			return { ...s, tex: p.body };
		});
	if (refsChanged) {
		notes.push('\\cref and \\autoref were changed to \\ref, since the preamble doesn\'t load cleveref or hyperref.');
	}
	const body = ordered.map((s) => s.tex.trim()).join('\n\n');
	const extra = theoremPreamble(preamble, body);
	if (extra) {
		preamble = `${preamble.replace(/\s*$/, '\n')}${extra}\n`;
		notes.push('Added amsthm and theorem definitions to the preamble for the drafted results.');
	}
	if (/\\includegraphics\b/.test(body) && !/\\usepackage(\[[^\]]*\])?\{[^}]*\bgraphicx?\b[^}]*\}/.test(maskComments(preamble))) {
		preamble = `${preamble.replace(/\s*$/, '\n')}\\usepackage{graphicx}\n`;
		notes.push('Added graphicx to the preamble for the figures.');
	}

	const before =`${preamble}${head.replace(/\s*$/, '\n\n')}`;
	const spans: Assembled['spans'] = [];
	let line = before.split('\n').length;
	const parts: string[] = [];
	for (const s of ordered) {
		const t = s.tex.trim();
		spans.push({ index: s.index, start: line, lines: t.split('\n').length });
		parts.push(t);
		line += t.split('\n').length + 1;
	}
	rest = `${before}${parts.join('\n\n')}\n\n${tail.replace(/^\s*/, '')}`;
	return { text: rest, spans, notes };
}

/** Which section a manuscript line belongs to, and the line within it. */
export function sectionAtLine(spans: Assembled['spans'], line: number): { index: number; line: number } | undefined {
	const s = spans.find((x) => line >= x.start && line < x.start + x.lines);
	return s ? { index: s.index, line: line - s.start + 1 } : undefined;
}

/** The first error in compile_latex's output for `fileName`: its line and message. */
export function firstLatexError(output: string, fileName: string): { line: number; message: string } | undefined {
	const escaped = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const m = new RegExp(`(?:^|[\\\\/\\s])${escaped}:(\\d+): (.*)`, 'm').exec(output);
	return m ? { line: Number(m[1]), message: m[2].trim() } : undefined;
}

export interface CompileResult {
	assembled: Assembled;
	/** The sections, with any fixes. */
	written: WrittenSection[];
	/** Whether the last compile succeeded; undefined when LaTeX couldn't be run. */
	compiled: boolean | undefined;
	/** compile_latex's last report. */
	report: string;
}

/**
 * Assemble the manuscript and compile it (with `compile`, which compiles
 * a copy and returns compile_latex's report); for each error in a
 * section, ask the model to fix that section, at most twice per section.
 */
export async function compileAndFix(
	model: JsonModel,
	ctx: SectionContext,
	main: string,
	written: WrittenSection[],
	abstract: string | undefined,
	compile: (text: string) => Promise<string>,
	options: { fileName: string; signal?: AbortSignal; onProgress?: (message: string) => void },
): Promise<CompileResult> {
	const sections = [...written].sort((a, b) => a.index - b.index);
	const attempts = new Map<number, number>();
	for (;;) {
		const assembled = assembleManuscript(main, sections, abstract, new Set(ctx.authorSections?.keys()));
		options.onProgress?.('compiling the manuscript');
		let report: string;
		try {
			report = await compile(assembled.text);
		} catch (error) {
			return { assembled, written: sections, compiled: undefined, report: `LaTeX couldn't be run: ${(error as Error).message}` };
		}
		if (!/^Did not compile/.test(report) && !/^bibtex failed/.test(report)) {
			return { assembled, written: sections, compiled: true, report };
		}
		const error = firstLatexError(report, options.fileName);
		const at = error && sectionAtLine(assembled.spans, error.line);
		const tries = at ? attempts.get(at.index) ?? 0 : 2;
		if (!error || !at || tries >= 2 || ctx.authorSections?.has(at.index)) {
			return { assembled, written: sections, compiled: false, report };
		}
		attempts.set(at.index, tries + 1);
		const k = sections.findIndex((s) => s.index === at.index);
		const lines = sections[k].tex.split('\n');
		// TeX often notices a problem a little after it: show the lines before too, and what common errors mean.
		const before = lines.slice(Math.max(0, at.line - 4), at.line - 1);
		const hint = /Missing \$ inserted/.test(error.message)
			? '\nThis usually means maths (_, ^, \\theta, \\frac, ...) outside $...$, or a blank line inside a displayed equation.'
			: /Undefined control sequence/.test(error.message)
				? '\nThis means a command that is not defined: use standard LaTeX and amsmath commands only.'
				: /Environment .* undefined/.test(error.message)
					? '\nUse only theorem, proposition, lemma, corollary, definition, conjecture, remark, result, proof, equation, align, table and tabular environments.'
					: '';
		const context = `Line ${at.line} of the section: ${lines[at.line - 1] ?? ''}\npdflatex: ${error.message}${hint}${before.length ? `\nThe lines before it:\n${before.join('\n')}` : ''}`;
		options.onProgress?.(`fixing "${sections[k].title}" for pdflatex`);
		const fixed = await fixSection(model, ctx, at.index, sections[k].tex, context, options.signal);
		sections[k] = { ...fixed, changes: [...sections[k].changes, ...fixed.changes.filter((c) => !sections[k].changes.includes(c))] };
	}
}

/** The written sections as the author reviews the checks: what each check changed. */
export function sectionsMarkdown(title: string, written: WrittenSection[], notes: string[], abstractChanges: string[] = []): string {
	const parts = [`# Sections of "${title}"`, '', `${written.length} section${written.length === 1 ? '' : 's'} written. TheoremDesk's checks:`, ''];
	for (const w of [...written].sort((a, b) => a.index - b.index)) {
		parts.push(`## ${w.index + 1}. ${w.title}`, '');
		parts.push(...(w.changes.length ? w.changes.map((c) => `- ${c}`) : ['- Nothing to correct.']));
		if (w.problem) {
			parts.push(`- **Still to fix:** ${w.problem}`);
		}
		parts.push('');
	}
	if (abstractChanges.length) {
		parts.push('## Abstract', '', ...abstractChanges.map((c) => `- ${c}`), '');
	}
	if (notes.length) {
		parts.push('## Notes', '', ...notes.map((n) => `- ${n}`), '');
	}
	parts.push('Lines marked `% TheoremDesk:` in the manuscript are for you to check.', '');
	return parts.join('\n');
}
