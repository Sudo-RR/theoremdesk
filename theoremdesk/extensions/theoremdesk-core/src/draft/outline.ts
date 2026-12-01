// Draft the Paper, stage 1: the outline. A plan of the paper (sections,
// the results it states and how each is supported, the literature to find,
// the figures), from the project's materials. The author reviews it before
// anything is written. Free of the `vscode` API.
//
// Adapted from PaperOrchestra's outline agent (Google Research, Apache-2.0;
// see NOTICE), changed for mathematics and physics papers: a results plan
// with how each result is supported (proven in Lean, computed, numerical),
// every claim tied to an item in the materials, and checks that the model
// can't claim a proof Lean doesn't have or a paper the author never named.

import { askJson, cleanQuery, JsonModel, mentionedIn } from '../wizard';
import { Materials, materialsMarkdown } from './materials';

export type DraftMode = 'math-physics' | 'ml';

export const RESULT_KINDS = ['theorem', 'proposition', 'lemma', 'corollary', 'definition', 'derivation', 'computation', 'numerical_result', 'conjecture'] as const;
export const EVIDENCE = ['proven_in_lean', 'computed', 'numerical', 'cited', 'argued', 'conjectured'] as const;
export type Evidence = (typeof EVIDENCE)[number];

export interface OutlineSection {
	title: string;
	/** What the section is for, in one sentence. */
	purpose: string;
	/** What it says, point by point. */
	points: string[];
	/** Material IDs it draws on (B1, T2, R3, ...). */
	uses: string[];
	subsections: string[];
}

export interface OutlineResult {
	label: string;
	kind: (typeof RESULT_KINDS)[number];
	statement: string;
	evidence: Evidence;
	materials: string[];
	/** The Lean theorem it corresponds to, or "". */
	lean_name: string;
}

export interface Outline {
	title: string;
	summary: string;
	sections: OutlineSection[];
	results: OutlineResult[];
	literature: {
		introduction: { hook: string; gap: string; queries: string[] };
		related_work: { cluster: string; queries: string[]; limitation: string; bridge: string }[];
		named_works: string[];
	};
	figures: { figure_id: string; objective: string; materials: string[] }[];
}

export interface OutlineCheck {
	outline: Outline;
	/** What the checks changed, for the author: each a plain sentence. */
	corrections: string[];
}

// ---------------------------------------------------------------------------
// The prompt

const COMMON_RULES = `Rules:
1. Use only the materials. Every section's "uses", every result's "materials" and every figure's "materials" list IDs from the materials (B1, N1, T1, R1, P1, ...). Never invent results, data, values or references.
2. Sections: follow the template's sections where they fit, adding or splitting where the paper needs it. Start with an introduction and end with a conclusion or discussion. 4 to 8 sections. "points" are the specific things each section says, 2 to 6 short sentences each.
3. results: every theorem, proposition, lemma, derivation or computed or numerical result the paper states, with a label (thm:energy, prop:period, ...), a precise statement, and its evidence:
   - "proven_in_lean": only when a Lean result in the materials is marked proven and states it; give its full name in lean_name.
   - "computed": derived symbolically (SymPy, by hand) in the materials.
   - "numerical": from a numerical result in the materials.
   - "cited": a known result the paper uses from the literature.
   - "argued": shown in the paper's text without a formal proof.
   - "conjectured": stated but not established, including Lean results marked "not yet proven".
   lean_name is "" when there is no Lean result.
4. literature, for a literature search that runs next (don't cite or invent papers here):
   - introduction: the hook (why the problem matters), the gap (what is missing), and 2 to 4 search phrases for foundational papers and reviews.
   - related_work: 1 to 3 clusters of closely related work, each with 1 to 3 search phrases, the limitation the paper addresses, and the bridge (how this paper goes beyond it).
   - Search phrases are 2 to 6 words, as typed into a paper search, with standard terminology. No quotes, boolean operators, author names or years.
   - named_works: only papers, books or results the materials name explicitly, copied as written. Usually empty.
5. figures: 0 to 4 plots the paper needs, each with an id (fig_period_vs_amplitude) and what it shows, from which materials. Only plots of data or functions in the materials: a curve or a data series, never a few single numbers (those belong in the text).
6. summary: two sentences on what the paper shows, in the materials' own terms.`;

export const OUTLINE_SYSTEM: Record<DraftMode, string> = {
	'math-physics': `You are an experienced researcher in mathematics and theoretical physics, planning a paper from a project's materials. Write a detailed outline as one JSON object. Do not write the paper itself.

A mathematics or physics paper states its results precisely, says how each is established, and separates what is proven from what is computed, measured or conjectured. Results proven in Lean can be called proven; anything else must say what supports it.

${COMMON_RULES}`,
	ml: `You are an experienced machine-learning researcher, planning a paper from a project's materials (method, experiments and results). Write a detailed outline as one JSON object. Do not write the paper itself.

Claims must match the experiments in the materials: don't generalise beyond the datasets and evaluations reported.

${COMMON_RULES}`,
};

const EXAMPLE_MATERIALS = `**Manuscript:** \`manuscript/main.tex\` (revtex4-2). Sections in the template: Introduction, Methods, Results, Conclusion.

## Brief

### B1: Research brief
I want to compute the period of the nonlinear pendulum at large amplitude with elliptic integrals and compare it with numerical integration.

## Lean results

### T1: theorem Pendulum.energy_conserved
*lean/Pendulum/Basic.lean* · **not yet proven** (sorry)

(sol : Solution) : energy sol t = energy sol 0

## Computed and numerical results

### R1: Notebook: Pendulum period
*notebooks/02_pendulum.ipynb*

Outputs:
T(theta0) = 4 sqrt(L/g) K(sin^2(theta0/2))
---
max relative difference vs numerical integration: 3.1e-10`;

const EXAMPLE_OUTLINE: Outline = {
	title: 'The period of the nonlinear pendulum at large amplitude',
	summary: 'The pendulum period is given exactly by a complete elliptic integral. Numerical integration of Hamilton’s equations reproduces it to a relative difference of 3.1e-10.',
	sections: [
		{ title: 'Introduction', purpose: 'Why the small-angle period fails at large amplitude.', points: ['The small-angle period is independent of amplitude.', 'At large amplitude the period grows.', 'We give the exact period and check it numerically.'], uses: ['B1'], subsections: [] },
		{ title: 'The exact period', purpose: 'Derive the period from energy conservation.', points: ['Energy conservation reduces the motion to a quadrature.', 'The quadrature is a complete elliptic integral of the first kind.'], uses: ['R1', 'T1'], subsections: [] },
		{ title: 'Numerical check', purpose: 'Compare with numerical integration.', points: ['We integrate Hamilton’s equations numerically.', 'The relative difference is at most 3.1e-10.'], uses: ['R1'], subsections: [] },
		{ title: 'Conclusion', purpose: 'Summarise and note what remains.', points: ['The exact formula holds to numerical precision.', 'Energy conservation is stated in Lean but not yet proved.'], uses: ['R1', 'T1'], subsections: [] },
	],
	results: [
		{ label: 'prop:period', kind: 'proposition', statement: 'For release from rest at amplitude theta0, T = 4 sqrt(L/g) K(sin^2(theta0/2)).', evidence: 'computed', materials: ['R1'], lean_name: '' },
		{ label: 'thm:energy', kind: 'theorem', statement: 'The energy of every solution is constant in time.', evidence: 'conjectured', materials: ['T1'], lean_name: 'Pendulum.energy_conserved' },
		{ label: 'res:agreement', kind: 'numerical_result', statement: 'Numerical integration matches the exact period to a relative difference of at most 3.1e-10.', evidence: 'numerical', materials: ['R1'], lean_name: '' },
	],
	literature: {
		introduction: { hook: 'The pendulum is the standard example of a nonlinear oscillator.', gap: 'Large-amplitude periods need the exact elliptic-integral form, not the small-angle formula.', queries: ['nonlinear pendulum period', 'large amplitude pendulum approximation'] },
		related_work: [{ cluster: 'Approximations to the pendulum period', queries: ['pendulum period approximation formula'], limitation: 'Approximate formulas lose accuracy near 180 degrees.', bridge: 'We use the exact elliptic form and verify it numerically.' }],
		named_works: [],
	},
	figures: [{ figure_id: 'fig_period_vs_amplitude', objective: 'Period against amplitude, exact and numerical, relative to the small-angle period.', materials: ['R1'] }],
};

const str = { type: 'string' };
const strs = { type: 'array', items: str };
export const OUTLINE_SCHEMA = {
	name: 'paper_outline',
	schema: {
		type: 'object',
		properties: {
			title: str,
			summary: str,
			sections: {
				type: 'array',
				minItems: 2,
				maxItems: 10,
				items: { type: 'object', properties: { title: str, purpose: str, points: strs, uses: strs, subsections: strs }, required: ['title', 'purpose', 'points', 'uses', 'subsections'], additionalProperties: false },
			},
			results: {
				type: 'array',
				maxItems: 20,
				items: {
					type: 'object',
					properties: { label: str, kind: { type: 'string', enum: [...RESULT_KINDS] }, statement: str, evidence: { type: 'string', enum: [...EVIDENCE] }, materials: strs, lean_name: str },
					required: ['label', 'kind', 'statement', 'evidence', 'materials', 'lean_name'],
					additionalProperties: false,
				},
			},
			literature: {
				type: 'object',
				properties: {
					introduction: { type: 'object', properties: { hook: str, gap: str, queries: strs }, required: ['hook', 'gap', 'queries'], additionalProperties: false },
					related_work: {
						type: 'array',
						maxItems: 4,
						items: { type: 'object', properties: { cluster: str, queries: strs, limitation: str, bridge: str }, required: ['cluster', 'queries', 'limitation', 'bridge'], additionalProperties: false },
					},
					named_works: strs,
				},
				required: ['introduction', 'related_work', 'named_works'],
				additionalProperties: false,
			},
			figures: {
				type: 'array',
				maxItems: 6,
				items: { type: 'object', properties: { figure_id: str, objective: str, materials: strs }, required: ['figure_id', 'objective', 'materials'], additionalProperties: false },
			},
		},
		required: ['title', 'summary', 'sections', 'results', 'literature', 'figures'],
		additionalProperties: false,
	},
};

export function outlineMessages(materials: Materials, mode: DraftMode = 'math-physics') {
	return [
		{ role: 'system' as const, content: OUTLINE_SYSTEM[mode] },
		{ role: 'user' as const, content: `Materials:\n\n${EXAMPLE_MATERIALS}` },
		{ role: 'assistant' as const, content: JSON.stringify(EXAMPLE_OUTLINE) },
		{ role: 'user' as const, content: `Materials:\n\n${materialsMarkdown(materials)}` },
	];
}

// ---------------------------------------------------------------------------
// The checks

const isStr = (v: unknown): v is string => typeof v === 'string';
const strings = (v: unknown, max = 50) => (Array.isArray(v) ? v.filter(isStr).map((s) => s.trim()).filter(Boolean).slice(0, max) : []);

/**
 * Validate an outline against the materials, fixing what can be fixed and
 * saying so: unknown material IDs are dropped; "proven_in_lean" stands only
 * for a Lean result in the materials whose proof is complete; papers the
 * materials never name are removed; search phrases are cleaned.
 */
export function checkOutline(raw: unknown, materials: Materials): OutlineCheck {
	const o = raw as Record<string, any>;
	if (!o || !isStr(o.title) || !Array.isArray(o.sections)) {
		throw new Error('it needs a title and sections');
	}
	const corrections: string[] = [];
	const ids = new Set(materials.items.map((i) => i.id));
	const known = (list: unknown, where: string) => {
		const all = strings(list);
		const bad = all.filter((id) => !ids.has(id));
		if (bad.length) {
			corrections.push(`${where} referred to ${bad.join(', ')}, which ${bad.length === 1 ? 'isn’t' : 'aren’t'} in the materials; removed.`);
		}
		return all.filter((id) => ids.has(id));
	};

	const sections: OutlineSection[] = o.sections
		.filter((s: any) => isStr(s?.title) && s.title.trim())
		.slice(0, 10)
		.map((s: any) => ({ title: s.title.trim(), purpose: isStr(s.purpose) ? s.purpose.trim() : '', points: strings(s.points, 10), uses: known(s.uses, `Section "${s.title.trim()}"`), subsections: strings(s.subsections, 8) }));
	if (sections.length < 2) {
		throw new Error('it needs at least two sections');
	}

	const theorems = materials.items.filter((i) => i.kind === 'theorem');
	const leanMatch = (name: string) => theorems.find((t) => t.leanName === name || (t.leanName && (t.leanName.endsWith(`.${name}`) || name.endsWith(`.${t.leanName}`))));
	const results: OutlineResult[] = (Array.isArray(o.results) ? o.results : [])
		.filter((r: any) => isStr(r?.statement) && r.statement.trim())
		.slice(0, 20)
		.map((r: any, i: number) => {
			const label = isStr(r.label) && r.label.trim() ? r.label.trim().replace(/\s+/g, '_') : `res:${i + 1}`;
			const kind = (RESULT_KINDS as readonly string[]).includes(r.kind) ? r.kind : 'proposition';
			let evidence: Evidence = (EVIDENCE as readonly string[]).includes(r.evidence) ? r.evidence : 'argued';
			let lean = isStr(r.lean_name) ? r.lean_name.trim() : '';
			const used = known(r.materials, `Result ${label}`);
			const match = lean ? leanMatch(lean) : undefined;
			if (lean && !match) {
				corrections.push(`Result ${label} named the Lean result ${lean}, which isn’t in the project; the name was removed.`);
				lean = '';
			}
			if (match) {
				lean = match.leanName!;
				if (!used.includes(match.id)) {
					used.push(match.id);
				}
			}
			if (evidence === 'proven_in_lean' && !(match && match.proven)) {
				const next: Evidence = match ? 'conjectured' : 'argued';
				corrections.push(
					match
						? `Result ${label} was marked proven in Lean, but ${match.leanName} still uses sorry: marked conjectured until the proof is complete.`
						: `Result ${label} was marked proven in Lean, but no Lean result states it: marked argued.`,
				);
				evidence = next;
			}
			return { label, kind, statement: r.statement.trim(), evidence, materials: used, lean_name: lean };
		});
	// A complete Lean proof the outline mentions should be credited as one.
	for (const r of results) {
		const match = r.lean_name ? leanMatch(r.lean_name) : undefined;
		if (match?.proven && r.evidence !== 'proven_in_lean' && r.evidence !== 'cited') {
			corrections.push(`Result ${r.label} is proven in Lean (${match.leanName}): marked proven_in_lean.`);
			r.evidence = 'proven_in_lean';
		}
	}

	const lit = (o.literature ?? {}) as Record<string, any>;
	const queries = (v: unknown, max: number) => strings(v, max).map(cleanQuery).filter((q) => q.length >= 3);
	const intro = (lit.introduction ?? {}) as Record<string, any>;
	const materialText = materials.items.map((i) => `${i.title}\n${i.text}`).join('\n');
	const named = strings(lit.named_works, 10);
	const keptNamed = named.filter((w) => mentionedIn(materialText, w));
	if (keptNamed.length < named.length) {
		corrections.push(`Removed ${named.length - keptNamed.length} named work${named.length - keptNamed.length === 1 ? '' : 's'} that the materials don’t mention: ${named.filter((w) => !keptNamed.includes(w)).join('; ')}.`);
	}
	const literature = {
		introduction: { hook: isStr(intro.hook) ? intro.hook.trim() : '', gap: isStr(intro.gap) ? intro.gap.trim() : '', queries: queries(intro.queries, 5) },
		related_work: (Array.isArray(lit.related_work) ? lit.related_work : [])
			.filter((c: any) => isStr(c?.cluster))
			.slice(0, 4)
			.map((c: any) => ({ cluster: c.cluster.trim(), queries: queries(c.queries, 3), limitation: isStr(c.limitation) ? c.limitation.trim() : '', bridge: isStr(c.bridge) ? c.bridge.trim() : '' })),
		named_works: keptNamed,
	};
	if (literature.introduction.queries.length + literature.related_work.reduce((s: number, c: { queries: string[] }) => s + c.queries.length, 0) === 0) {
		throw new Error('it needs search phrases for the literature (introduction.queries or related_work queries)');
	}

	const seen = new Set<string>();
	const figures = (Array.isArray(o.figures) ? o.figures : [])
		.filter((f: any) => isStr(f?.objective) && f.objective.trim())
		.slice(0, 6)
		.map((f: any, i: number) => {
			let id = (isStr(f.figure_id) ? f.figure_id : `fig_${i + 1}`).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || `fig_${i + 1}`;
			if (!id.startsWith('fig_')) {
				id = `fig_${id}`;
			}
			while (seen.has(id)) {
				id = `${id}_${i + 1}`;
			}
			seen.add(id);
			return { figure_id: id, objective: f.objective.trim(), materials: known(f.materials, `Figure ${id}`) };
		});

	return { outline: { title: o.title.trim(), summary: isStr(o.summary) ? o.summary.trim() : '', sections, results, literature, figures }, corrections };
}

export async function generateOutline(model: JsonModel, materials: Materials, options: { mode?: DraftMode; signal?: AbortSignal } = {}): Promise<OutlineCheck> {
	let check: OutlineCheck | undefined;
	await askJson(
		model,
		outlineMessages(materials, options.mode),
		OUTLINE_SCHEMA,
		(v) => {
			check = checkOutline(v, materials);
			return check;
		},
		{ maxTokens: 3500, signal: options.signal },
	);
	return check!;
}

const EVIDENCE_WORDS: Record<Evidence, string> = {
	proven_in_lean: 'proven in Lean',
	computed: 'computed',
	numerical: 'numerical',
	cited: 'from the literature',
	argued: 'argued in the text',
	conjectured: 'conjectured (not established)',
};

/** The outline as the author reviews it. */
export function outlineMarkdown(check: OutlineCheck): string {
	const o = check.outline;
	const parts = [`# ${o.title}`, '', o.summary, '', '## Sections', ''];
	o.sections.forEach((s, i) => {
		parts.push(`### ${i + 1}. ${s.title}`, '', `*${s.purpose}*${s.uses.length ? ` (uses ${s.uses.join(', ')})` : ''}`, '', ...s.points.map((p) => `- ${p}`), ...(s.subsections.length ? ['', `Subsections: ${s.subsections.join('; ')}`] : []), '');
	});
	if (o.results.length) {
		parts.push('## Results and how each is supported', '', '| Label | Kind | Statement | Support | From |', '|---|---|---|---|---|');
		for (const r of o.results) {
			parts.push(`| \`${r.label}\` | ${r.kind} | ${r.statement.replace(/\|/g, '\\|')} | ${EVIDENCE_WORDS[r.evidence]}${r.lean_name ? ` (\`${r.lean_name}\`)` : ''} | ${r.materials.join(', ')} |`);
		}
		parts.push('');
	}
	const l = o.literature;
	parts.push('## Literature to find', '', `**Introduction.** ${l.introduction.hook} ${l.introduction.gap}`, '', ...l.introduction.queries.map((q) => `- "${q}"`), '');
	for (const c of l.related_work) {
		parts.push(`**Related work: ${c.cluster}.** ${c.limitation} ${c.bridge}`, '', ...c.queries.map((q) => `- "${q}"`), '');
	}
	if (l.named_works.length) {
		parts.push(`Named in the materials: ${l.named_works.join('; ')}`, '');
	}
	if (o.figures.length) {
		parts.push('## Figures', '', ...o.figures.map((f) => `- \`${f.figure_id}\`: ${f.objective}${f.materials.length ? ` (${f.materials.join(', ')})` : ''}`), '');
	}
	if (check.corrections.length) {
		parts.push('## Corrected by TheoremDesk’s checks', '', ...check.corrections.map((c) => `- ${c}`), '');
	}
	return parts.join('\n');
}
