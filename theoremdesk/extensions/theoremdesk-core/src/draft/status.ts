// Draft-panel state derived from saved artifacts, without the VS Code API.
import * as path from 'path';
import { plainRefs, savedSection, sectionFileName } from './sections';
import { authorSections, manuscriptParts, titleKey } from './authorText';

export const DRAFT_STAGES = ['materials', 'outline', 'literature', 'figures', 'sections', 'review'] as const;
export type DraftStage = typeof DRAFT_STAGES[number];
export interface DraftArtifact { label: string; file: string }
export interface DraftStageStatus {
	id: DraftStage; label: string; command: string;
	status: 'ready' | 'waiting' | 'saved' | 'partial' | 'invalid';
	detail: string; reason?: string; artifacts: DraftArtifact[];
}
export const STAGE_LABELS: Record<DraftStage, string> = { materials: 'Gather Materials', outline: 'Write the Outline', literature: 'Find the Literature', figures: 'Make the Figures', sections: 'Write the Sections', review: 'Review and Revise' };
export const STAGE_COMMANDS: Record<DraftStage, string> = Object.fromEntries(DRAFT_STAGES.map((s) => [s, `theoremdesk.draft.${s === 'materials' ? 'start' : s}`])) as Record<DraftStage, string>;
type Reader = (file: string) => string | undefined;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function draftStatus(root: string, read: Reader): DraftStageStatus[] {
	const base = path.join(root, '.theoremdesk', 'draft');
	const errors = new Map<string, string>();
	const json = (file: string): unknown => {
		const raw = read(path.join(base, file));
		if (raw === undefined) { return undefined; }
		try { return JSON.parse(raw); } catch { errors.set(file, `${file} is not valid JSON. Open it to fix it or run the stage again.`); return undefined; }
	};
	const materials = json('materials.json'), outline = json('outline.json');
	const materialReady = object(materials) && Array.isArray(materials.items) && object(materials.manuscript) && typeof materials.manuscript.file === 'string';
	const outlineReady = object(outline) && typeof outline.title === 'string' && Array.isArray(outline.sections) && outline.sections.length > 0 && outline.sections.every((s) => object(s) && typeof s.title === 'string');
	const stages = DRAFT_STAGES.map((id): DraftStageStatus => ({ id, label: STAGE_LABELS[id], command: STAGE_COMMANDS[id], status: id === 'materials' ? 'ready' : 'waiting', detail: id === 'materials' ? 'Start here' : 'Gather materials first', artifacts: [] }));
	const stage = (id: DraftStage) => stages[DRAFT_STAGES.indexOf(id)];
	const artifact = (id: DraftStage, label: string, file: string) => {
		if (read(path.join(base, file)) !== undefined) { stage(id).artifacts.push({ label, file: path.join(base, file) }); }
	};
	const invalid = (id: DraftStage, file: string, value: unknown, valid: boolean) => {
		if (errors.has(file) || (value !== undefined && !valid)) { Object.assign(stage(id), { status: 'invalid', detail: 'Saved file needs attention', reason: errors.get(file) ?? `${file} has an unexpected structure. Open it to fix it or run the stage again.` }); }
	};
	if (materialReady) {
		Object.assign(stage('materials'), { status: 'saved', detail: `${(materials.items as unknown[]).length} materials saved` });
		Object.assign(stage('outline'), { status: 'ready', detail: 'Ready to plan the paper' });
		for (const id of ['literature', 'figures', 'sections', 'review'] as DraftStage[]) { stage(id).detail = 'Write the outline first'; }
	}
	if (materialReady && outlineReady) {
		Object.assign(stage('outline'), { status: 'saved', detail: `${(outline.sections as unknown[]).length} sections planned` });
		for (const id of ['literature', 'figures', 'sections', 'review'] as DraftStage[]) { Object.assign(stage(id), { status: 'ready', detail: id === 'review' ? 'Review the current manuscript' : 'Ready' }); }
		const citations = json('citations.json');
		if (Array.isArray(citations) && citations.every((c) => object(c) && typeof c.key === 'string')) { Object.assign(stage('literature'), { status: 'saved', detail: `${citations.length} papers selected` }); }
		invalid('literature', 'citations.json', citations, Array.isArray(citations) && citations.every((c) => object(c) && typeof c.key === 'string'));
		const figures = json('figures.json');
		if (object(figures) && Array.isArray(figures.figures)) { Object.assign(stage('figures'), { status: 'saved', detail: `${figures.figures.length} figures saved` }); }
		invalid('figures', 'figures.json', figures, object(figures) && Array.isArray(figures.figures));
		const sections = outline.sections as { title: string }[];
		const cached = sections.map((s, i) => savedSection(read(path.join(base, 'sections', sectionFileName(i, s.title))), s.title));
		const count = cached.filter((s) => s !== undefined).length;
		if (count) { Object.assign(stage('sections'), { status: count === sections.length ? 'saved' : 'partial', detail: count === sections.length ? `${count} sections saved` : `${count} of ${sections.length} saved · resume` }); }
		const manuscript = path.resolve(root, (materials.manuscript as { file: string }).file);
		const relative = path.relative(root, manuscript);
		const safe = relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
		const current = safe ? read(manuscript) : undefined;
		const assembled = read(path.join(base, 'main.tex'));
		if (assembled && read(path.join(base, 'sections.md')) !== undefined) {
			try {
				const parts = manuscriptParts(assembled);
				const ownership = json('author-text.json');
				const validOwnership = Array.isArray(ownership) && ownership.every((s) => typeof s === 'string');
				const authors = current ? authorSections(current, validOwnership ? read(path.join(base, 'applied.tex')) : undefined, validOwnership ? ownership as string[] : []) : [];
				const normal = (s: string) => s.replace(/\r\n/g, '\n').trim();
				const matches = sections.every((s, i) => {
					const author = authors.find((a) => titleKey(a.title) === titleKey(s.title));
					const expected = author?.tex ?? (cached[i] !== undefined ? plainRefs(parts.prefix, cached[i]!).body : undefined);
					return expected !== undefined && parts.sections.some((p) => titleKey(p.title) === titleKey(s.title) && normal(p.tex) === normal(expected));
				});
				if (matches && authors.every((a) => parts.sections.some((p) => normal(p.tex) === normal(a.tex)))) { Object.assign(stage('sections'), { status: 'saved', detail: 'Assembled draft saved' }); }
			} catch { Object.assign(stage('sections'), { status: 'invalid', detail: 'Assembled draft needs attention', reason: 'Open main.tex and check the document and section structure.' }); }
		}
		const review = json('review.json');
		if (object(review) && Array.isArray(review.rounds) && typeof review.source === 'string' && typeof review.complete === 'boolean') {
			const applied = review.complete && current === review.text && current !== review.source;
			const stale = current === undefined || (current !== review.source && !applied);
			Object.assign(stage('review'), { status: stale ? 'ready' : review.complete ? 'saved' : 'partial', detail: stale ? 'Manuscript changed · start a new review' : applied ? 'Reviewed draft applied' : `${review.rounds.length} of 3 rounds saved${review.complete ? '' : ' · resume'}` });
		}
		invalid('review', 'review.json', review, object(review) && Array.isArray(review.rounds) && typeof review.source === 'string' && typeof review.complete === 'boolean');
	}
	invalid('materials', 'materials.json', materials, materialReady);
	invalid('outline', 'outline.json', outline, outlineReady);
	for (const [id, files] of Object.entries({ materials: ['materials.md', 'notes.md', 'materials.json'], outline: ['outline.md', 'outline.json'], literature: ['literature.md', 'citations.json'], figures: ['figures.md', 'figures.json'], sections: ['sections.md', 'main.tex'], review: ['review.md', 'reviewed.tex', 'review.json'] }) as [DraftStage, string[]][]) {
		for (const file of files) { artifact(id, file.endsWith('.json') ? `Edit ${file}` : `Open ${file}`, file); }
	}
	return stages;
}
