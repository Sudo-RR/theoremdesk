// Draft the Paper, stage 2: the literature. The outline's searches run on
// TheoremDesk's sources, group by group (the introduction's foundations,
// then each cluster of related work); the results are ranked by meaning
// against what each group is for, the model rates the closest, and the
// best are proposed. Papers the materials name are looked up directly;
// papers already in the bibliography are kept. Every paper is a record a
// source returned, never a model's recollection. After the author's
// review, the chosen papers go into the bibliography (INSPIRE's own entry
// where it has one), and a citation map records, for the writing stage,
// which papers each section may cite and why. Free of the `vscode` API.
//
// Adapted from PaperOrchestra's literature agent (Google Research,
// Apache-2.0; see NOTICE): there, Gemini with Google Search finds
// candidates and Semantic Scholar verifies them; here, TheoremDesk's
// literature sources do both, so no key or Google account is needed.

import { addToBib, bestForBibliography, findInBib, LiteratureSource, Paper } from '../literature';
import { lookupPaper } from '../sources';
import { Candidate, Embedder, findCandidates, JsonModel, screenCandidates } from '../wizard';
import { Materials } from './materials';
import { Outline } from './outline';

export interface LiteratureGroup {
	id: string;
	section: 'introduction' | 'related_work';
	title: string;
	/** What the group's papers are for: ranks and rates them. */
	context: string;
	queries: string[];
}

export interface LiteraturePaper {
	paper: Paper;
	similarity: number;
	rating?: number;
	reason?: string;
	/** Proposed for the reading list. */
	selected: boolean;
	/** Why it's here when it wasn't found by the group's searches. */
	origin: 'search' | 'named' | 'bibliography';
	/** Its key, when it's already in the bibliography. */
	existingKey?: string;
}

export interface LiteratureResult {
	groups: { group: LiteratureGroup; papers: LiteraturePaper[] }[];
	/** Works the materials name: found, or not. */
	named: { work: string; found?: string }[];
	errors: string[];
}

/** The outline's literature plan as search groups. */
export function literatureGroups(outline: Outline, brief: string): LiteratureGroup[] {
	const groups: LiteratureGroup[] = [];
	const intro = outline.literature.introduction;
	if (intro.queries.length) {
		groups.push({
			id: 'introduction',
			section: 'introduction',
			title: 'Introduction: foundations and context',
			context: `${brief}\n\nThe introduction needs foundational papers and reviews for this: ${intro.hook} ${intro.gap}`.trim(),
			queries: intro.queries,
		});
	}
	outline.literature.related_work.forEach((c, i) => {
		if (c.queries.length) {
			groups.push({
				id: `related_${i + 1}`,
				section: 'related_work',
				title: `Related work: ${c.cluster}`,
				context: `${brief}\n\nRelated work on ${c.cluster}. ${c.limitation} ${c.bridge}`.trim(),
				queries: c.queries,
			});
		}
	});
	return groups;
}

export const paperIdentity = (p: Paper): string => (p.doi ? `doi:${p.doi.toLowerCase()}` : p.arxivId ? `arxiv:${p.arxivId}` : `title:${p.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`);

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);

/**
 * How well a found paper matches a name in the materials: the share of the
 * name's words the paper's title, authors and year contain, and the share
 * of the title's words the name contains. Both must be high, so a one-word
 * name ("Physlib") can't match an unrelated paper that shares the word.
 */
export function titleMatch(name: string, title: string, about = ''): number {
	const n = words(name);
	const t = words(title);
	const all = new Set([...t, ...words(about)]);
	if (!n.size || !t.size) {
		return 0;
	}
	const nameCovered = [...n].filter((w) => all.has(w)).length / n.size;
	const titleCovered = [...t].filter((w) => n.has(w)).length / t.size;
	return Math.min(nameCovered, titleCovered * 1.5);
}

/** A named work as a paper: by identifier if it has one, else by searching its title. */
async function findNamed(sources: LiteratureSource[], work: string): Promise<Paper | undefined> {
	const id = /\b(10\.\d{4,9}\/\S+|\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})\b/i.exec(work)?.[1];
	if (id) {
		const p = await lookupPaper(sources, id).catch(() => undefined);
		if (p?.title) {
			return p;
		}
	}
	let best: { p: Paper; score: number } | undefined;
	for (const s of sources) {
		const found = await s.search(work.replace(/[,.;:()"]/g, ' '), { maxResults: 5 }).catch(() => [] as Paper[]);
		for (const p of found) {
			const score = titleMatch(work, p.title, `${p.authors.join(' ')} ${p.year}`);
			if (!best || score > best.score) {
				best = { p, score };
			}
		}
		if (best && best.score >= 0.8) {
			break;
		}
	}
	return best && best.score >= 0.6 ? best.p : undefined;
}

export async function findLiterature(
	outline: Outline,
	materials: Materials,
	deps: {
		sources: LiteratureSource[];
		model?: JsonModel;
		embedder?: Embedder;
		embedQuery?: (q: string) => string;
		/** Papers published after this year are left out (0 or undefined: no limit). */
		cutoffYear?: number;
		/** How many to propose per group. */
		perGroup?: number;
		/** How many the model rates per group. */
		ratePerGroup?: number;
		bib?: string;
		onProgress?: (message: string) => void;
		signal?: AbortSignal;
	},
): Promise<LiteratureResult> {
	const brief = materials.items.filter((i) => i.kind === 'brief' || i.kind === 'note').map((i) => i.text).join('\n\n') || outline.summary;
	const groups = literatureGroups(outline, brief);
	const errors: string[] = [];
	const seen = new Set<string>();
	const result: LiteratureResult = { groups: [], named: [], errors };
	const bib = deps.bib ?? '';
	const tooNew = (p: Paper) => Boolean(deps.cutoffYear && p.year && p.year > deps.cutoffYear);

	for (const group of groups) {
		deps.onProgress?.(`${group.title}: searching`);
		const plan = { title: '', keywords: [], queries: group.queries.map((query) => ({ query, purpose: group.title })), arxivCategories: [], namedWorks: [] };
		const found = await findCandidates(deps.sources, plan, group.context, { embedder: deps.embedder, embedQuery: deps.embedQuery, limit: 15, perQuery: 10, onProgress: deps.onProgress, signal: deps.signal });
		errors.push(...found.errors);
		let candidates: Candidate[] = found.candidates.filter((c) => !tooNew(c.paper) && !seen.has(paperIdentity(c.paper)));
		if (deps.model && candidates.length) {
			deps.onProgress?.(`${group.title}: the model is reading the abstracts`);
			candidates = await screenCandidates(deps.model, group.context, candidates, { limit: deps.ratePerGroup ?? 8, signal: deps.signal });
		}
		const per = deps.perGroup ?? 6;
		const rated = candidates.some((c) => c.rating !== undefined);
		const papers: LiteraturePaper[] = candidates.map((c, i) => {
			const existingKey = findInBib(bib, c.paper);
			const selected = Boolean(existingKey) || (rated ? (c.rating ?? 0) >= 2 && i < per : i < Math.min(4, per));
			return { paper: c.paper, similarity: c.similarity, rating: c.rating, reason: c.reason, selected, origin: 'search', existingKey };
		});
		for (const p of papers.filter((p) => p.selected)) {
			seen.add(paperIdentity(p.paper));
		}
		result.groups.push({ group, papers });
	}

	// Works the materials name, looked up directly.
	if (outline.literature.named_works.length) {
		const named: LiteraturePaper[] = [];
		// A work the bibliography already holds needs no search.
		const cited = materials.items.filter((i) => i.kind === 'paper');
		for (const work of outline.literature.named_works) {
			const inBibliography = cited.find((c) => titleMatch(work, c.title, c.key ?? '') >= 0.5 || (c.key && work.toLowerCase().includes(c.key.toLowerCase())));
			if (inBibliography) {
				result.named.push({ work, found: `${inBibliography.title} (already in your bibliography as ${inBibliography.key})` });
				continue;
			}
			deps.onProgress?.(`Looking up "${work}"`);
			const p = await findNamed(deps.sources, work);
			result.named.push({ work, found: p?.title });
			if (p && !seen.has(paperIdentity(p))) {
				seen.add(paperIdentity(p));
				named.push({ paper: p, similarity: 1, selected: true, origin: 'named', reason: 'Named in your materials.', existingKey: findInBib(bib, p) });
			}
		}
		if (named.length) {
			result.groups.unshift({ group: { id: 'named', section: 'introduction', title: 'Named in your materials', context: brief, queries: [] }, papers: named });
		}
	}

	// The bibliography's papers stay on the reading list.
	const kept: LiteraturePaper[] = materials.items
		.filter((i) => i.kind === 'paper' && i.key)
		.map((i) => ({ paper: { source: 'crossref', id: i.key!, title: i.title, authors: [], abstract: '', year: 0, url: '' } as Paper, similarity: 1, selected: true, origin: 'bibliography', existingKey: i.key, reason: 'Already in your bibliography.' }));
	if (kept.length) {
		result.groups.push({ group: { id: 'bibliography', section: 'related_work', title: 'Already in your bibliography', context: '', queries: [] }, papers: kept });
	}
	return result;
}

/** One line of the citation map: what the writing stage may cite, and why. */
export interface CitationEntry {
	key: string;
	title: string;
	authors: string[];
	year: number;
	venue: string;
	/** Where and why to cite it. */
	use: string;
	section: 'introduction' | 'related_work';
	abstract: string;
}

/**
 * Add the chosen papers to the bibliography (INSPIRE's own entry when it
 * has the paper), and build the citation map for the writing stage.
 */
export async function applyLiterature(
	result: LiteratureResult,
	bib: string,
	sources: LiteratureSource[],
	onProgress: (done: number, total: number) => void = () => undefined,
): Promise<{ bib: string; citations: CitationEntry[]; added: string[] }> {
	const chosen = result.groups.flatMap(({ group, papers }) => papers.filter((p) => p.selected).map((p) => ({ group, p })));
	let text = bib;
	const citations: CitationEntry[] = [];
	const added: string[] = [];
	for (const [i, { group, p }] of chosen.entries()) {
		onProgress(i, chosen.length);
		let key = p.existingKey;
		if (!key) {
			const best = await bestForBibliography(p.paper, sources).catch(() => p.paper);
			const r = addToBib(text, best);
			text = r.text;
			key = r.key;
			if (r.added) {
				added.push(key);
			}
		}
		if (!citations.some((c) => c.key === key)) {
			citations.push({
				key,
				title: p.paper.title,
				authors: p.paper.authors.slice(0, 6),
				year: p.paper.year,
				venue: p.paper.journalShort ?? p.paper.journal ?? (p.paper.arxivId ? `arXiv:${p.paper.arxivId}` : ''),
				use: p.reason && !p.reason.startsWith(group.title) && p.reason.replace(/\.$/, '') !== group.title ? `${group.title}. ${p.reason}` : group.title,
				section: group.section,
				abstract: p.paper.abstract.slice(0, 600),
			});
		}
	}
	onProgress(chosen.length, chosen.length);
	return { bib: text, citations, added };
}

/** The reading list as the author reads it. */
export function literatureMarkdown(result: LiteratureResult, citations?: CitationEntry[]): string {
	const parts = ['# Literature for the draft', ''];
	if (citations) {
		parts.push(`${citations.length} papers are in the bibliography for the writing stage, with what each is cited for.`, '');
	}
	for (const { group, papers } of result.groups) {
		const chosen = papers.filter((p) => p.selected);
		parts.push(`## ${group.title}`, '');
		if (group.queries.length) {
			parts.push(`Searched: ${group.queries.map((q) => `"${q}"`).join(', ')}`, '');
		}
		for (const p of papers) {
			const meta = [p.paper.authors[0] ? `${p.paper.authors[0]}${p.paper.authors.length > 1 ? ' et al.' : ''}` : '', p.paper.year || '', p.paper.journalShort ?? p.paper.journal ?? ''].filter(Boolean).join(', ');
			parts.push(`- [${p.selected ? 'x' : ' '}] ${p.rating !== undefined ? `**${p.rating}** ` : ''}${p.paper.title}${meta ? ` (${meta})` : ''}${p.existingKey ? ` \`${p.existingKey}\`` : ''}${p.reason ? `: *${p.reason}*` : ''}`);
		}
		parts.push('', `${chosen.length} of ${papers.length} chosen.`, '');
	}
	const missing = result.named.filter((n) => !n.found);
	if (missing.length) {
		parts.push('## Named in the materials but not found', '', ...missing.map((n) => `- ${n.work}: add it by arXiv ID or DOI from the Literature view.`), '');
	}
	if (result.errors.length) {
		parts.push('## Sources that didn’t answer', '', ...[...new Set(result.errors)].map((e) => `- ${e}`), '');
	}
	return parts.join('\n');
}
