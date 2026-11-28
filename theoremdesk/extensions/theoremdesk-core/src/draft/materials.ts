// Draft the Paper, stage 0: the project's materials. What a paper can be
// written from, gathered from the project the way TheoremDesk already
// reads it, each with an ID the later stages must cite:
//   B  the research brief (the wizard's, the README's, or the abstract)
//   N  the author's own notes (.theoremdesk/draft/notes.md)
//   T  Lean theorems and lemmas: statement, and whether the proof is complete
//   R  computed and numerical results: notebook outputs, manuscript/generated/
//   P  papers in the bibliography
// Saved as materials.md (for the author to read and correct) and
// materials.json (for the stages). Free of the `vscode` API.
//
// Plays the role of PaperOrchestra's idea.md and experimental_log.md (see
// NOTICE), for mathematics and physics projects.

import * as fs from 'fs';
import * as path from 'path';
import { findDeclarations, maskComments } from '../mutate';

export type MaterialKind = 'brief' | 'note' | 'theorem' | 'result' | 'paper';

export interface Material {
	id: string;
	kind: MaterialKind;
	/** Where it came from, relative to the project. */
	source: string;
	title: string;
	text: string;
	/** Theorems: the full Lean name, and whether the proof is complete (no sorry or admit). */
	leanName?: string;
	proven?: boolean;
	/** Papers: the BibTeX key. */
	key?: string;
}

export interface Materials {
	version: 1;
	root: string;
	manuscript?: { file: string; documentClass?: string; sections: string[] };
	items: Material[];
	/** Things the author should know: what was cut or not found. */
	notes: string[];
}

const SKIP = new Set(['.git', '.lake', 'node_modules', '.venv', 'build', '__pycache__', '.ipynb_checkpoints', '.theoremdesk']);
const PROOF_KINDS = new Set(['theorem', 'lemma']);

function walk(root: string, dir: string, ext: RegExp, out: string[], max = 400): void {
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return;
	}
	for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
		if (out.length >= max) {
			return;
		}
		const p = path.join(dir, e.name);
		if (e.isDirectory()) {
			if (!SKIP.has(e.name)) {
				walk(root, p, ext, out, max);
			}
		} else if (ext.test(e.name)) {
			out.push(p);
		}
	}
}

const rel = (root: string, p: string) => path.relative(root, p).replace(/\\/g, '/');
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).trimEnd()} [...]` : s);
const read = (p: string) => {
	try {
		return fs.readFileSync(p, 'utf8');
	} catch {
		return undefined;
	}
};

/** Lean theorems and lemmas in a file: full name, statement, complete or not. */
export function leanResults(source: string): { name: string; kind: string; statement: string; proven: boolean; doc?: string }[] {
	const masked = maskComments(source);
	// Namespaces in force at each declaration, for full names.
	const opens: { at: number; ns: string[] }[] = [];
	const stack: string[] = [];
	for (const m of masked.matchAll(/^\s*(namespace|end|section)\s*([\w.]*)/gm)) {
		if (m[1] === 'namespace' && m[2]) {
			stack.push(m[2]);
		} else if (m[1] === 'end' && m[2] && stack[stack.length - 1] === m[2]) {
			stack.pop();
		}
		opens.push({ at: m.index ?? 0, ns: [...stack] });
	}
	const nsAt = (i: number) => [...opens].reverse().find((o) => o.at < i)?.ns ?? [];
	return findDeclarations(source)
		.filter((d) => PROOF_KINDS.has(d.kind))
		.map((d) => {
			const statement = source
				.slice(d.headerStart, d.assign >= 0 ? d.assign : d.end)
				.replace(/\s+/g, ' ')
				.trim();
			const proof = d.assign >= 0 ? masked.slice(d.assign, d.end) : '';
			const proven = d.assign >= 0 && !/\b(sorry|admit)\b/.test(proof);
			const before = source.slice(Math.max(0, d.start - 600), d.start);
			const doc = /\/--([\s\S]*?)-\/\s*(?:@\[[^\]]*\]\s*)?$/.exec(before)?.[1]?.replace(/\s+/g, ' ').trim();
			const ns = nsAt(d.start);
			return { name: [...ns, d.name].join('.'), kind: d.kind, statement, proven, doc };
		});
}

/** What a notebook shows: its first markdown cell, and its text and LaTeX outputs. */
export function notebookResults(json: string): { intro: string; outputs: string[] } {
	let nb: { cells?: { cell_type: string; source: string | string[]; outputs?: { output_type: string; text?: string | string[]; data?: Record<string, string | string[]> }[] }[] };
	try {
		nb = JSON.parse(json);
	} catch {
		return { intro: '', outputs: [] };
	}
	const join = (s: string | string[] | undefined) => (Array.isArray(s) ? s.join('') : s ?? '');
	const cells = nb.cells ?? [];
	const intro = join(cells.find((c) => c.cell_type === 'markdown')?.source).trim();
	const outputs: string[] = [];
	for (const c of cells) {
		for (const o of c.outputs ?? []) {
			const text = o.output_type === 'stream' ? join(o.text) : join(o.data?.['text/latex']) || join(o.data?.['text/markdown']) || join(o.data?.['text/plain']);
			const clean = text.replace(/\x1b\[[0-9;]*m/g, '').trim();
			if (clean && !/^<(Figure|matplotlib)/.test(clean)) {
				outputs.push(clean);
			}
		}
	}
	return { intro, outputs };
}

/** A BibTeX field's value, with nested braces ({Lean}) handled and removed. */
export function bibField(entry: string, field: string): string | undefined {
	const m = new RegExp(`\\b${field}\\s*=\\s*([{"])`, 'i').exec(entry);
	if (!m) {
		return undefined;
	}
	let i = m.index + m[0].length;
	let depth = 1;
	let out = '';
	for (; i < entry.length && depth > 0; i++) {
		const c = entry[i];
		if (m[1] === '"' && c === '"' && depth === 1) {
			break;
		}
		if (c === '{') {
			depth++;
		} else if (c === '}') {
			depth--;
			if (depth === 0) {
				break;
			}
		}
		if (c !== '{' && c !== '}') {
			out += c;
		}
	}
	return out.replace(/\s+/g, ' ').trim() || undefined;
}

function briefFrom(root: string): { text: string; source: string } | undefined {
	const project = read(path.join(root, '.theoremdesk', 'project.json'));
	if (project) {
		try {
			const brief = (JSON.parse(project) as { brief?: string }).brief;
			if (brief?.trim()) {
				return { text: brief.trim(), source: '.theoremdesk/project.json' };
			}
		} catch {
			// fall through
		}
	}
	const readme = read(path.join(root, 'README.md'));
	const section = readme && /^## Research brief\s*\n([\s\S]*?)(?=\n## |$)/m.exec(readme)?.[1]?.trim();
	if (section) {
		return { text: section, source: 'README.md' };
	}
	return undefined;
}

/** The manuscript: main.tex if there is one, else the first .tex with \documentclass. */
export function findManuscript(root: string): string | undefined {
	const tex: string[] = [];
	walk(root, root, /\.tex$/, tex, 200);
	const main = tex.find((f) => path.basename(f) === 'main.tex' && /\\documentclass/.test(read(f) ?? ''));
	return main ?? tex.find((f) => /\\documentclass/.test(read(f) ?? ''));
}

export function gatherMaterials(root: string, options: { maxResults?: number; maxChars?: number } = {}): Materials {
	const items: Material[] = [];
	const notes: string[] = [];
	const add = (kind: MaterialKind, prefix: string, m: Omit<Material, 'id' | 'kind'>) => {
		const n = items.filter((i) => i.kind === kind).length + 1;
		items.push({ id: `${prefix}${n}`, kind, ...m });
	};

	// The brief, and the author's notes.
	const manuscriptFile = findManuscript(root);
	const tex = manuscriptFile ? read(manuscriptFile) ?? '' : '';
	const brief = briefFrom(root);
	const abstract = /\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/.exec(tex)?.[1]?.replace(/^\s*%.*$/gm, '').trim();
	if (brief) {
		add('brief', 'B', { source: brief.source, title: 'Research brief', text: brief.text });
	} else if (abstract && abstract.length > 40) {
		add('brief', 'B', { source: rel(root, manuscriptFile!), title: 'Abstract', text: abstract });
	} else {
		notes.push('No research brief found (the wizard’s, a "## Research brief" section in README.md, or an abstract). Add one to .theoremdesk/draft/notes.md.');
	}
	const own = read(path.join(root, '.theoremdesk', 'draft', 'notes.md'));
	if (own?.replace(/^#.*$/gm, '').trim()) {
		add('note', 'N', { source: '.theoremdesk/draft/notes.md', title: 'Author’s notes', text: own.trim() });
	}

	// Lean results: what is proven, and what isn't yet.
	const leanFiles: string[] = [];
	walk(root, root, /\.lean$/, leanFiles);
	for (const f of leanFiles.filter((f) => !/[\\/](Attempts|lakefile)/.test(f))) {
		for (const r of leanResults(read(f) ?? '')) {
			add('theorem', 'T', {
				source: rel(root, f),
				title: `${r.kind} ${r.name}`,
				text: `${r.doc ? `${r.doc}\n` : ''}${cut(r.statement, 500)}`,
				leanName: r.name,
				proven: r.proven,
			});
		}
	}

	// Computed and numerical results.
	const maxResults = options.maxResults ?? 40;
	const notebooks: string[] = [];
	walk(root, root, /\.ipynb$/, notebooks, 50);
	for (const f of notebooks) {
		const { intro, outputs } = notebookResults(read(f) ?? '');
		if (outputs.length === 0) {
			notes.push(`${rel(root, f)} has no saved outputs: run it so its results can be used.`);
			continue;
		}
		const title = /^#\s*(.+)$/m.exec(intro)?.[1]?.trim() ?? path.basename(f, '.ipynb');
		add('result', 'R', { source: rel(root, f), title: `Notebook: ${title}`, text: cut(`${intro ? `${cut(intro, 400)}\n\nOutputs:\n` : ''}${outputs.map((o) => cut(o, 400)).join('\n---\n')}`, 1500) });
	}
	const generated: string[] = [];
	if (manuscriptFile) {
		walk(root, path.join(path.dirname(manuscriptFile), 'generated'), /\.(tex|txt|csv|md)$/, generated, 60);
	}
	for (const f of generated) {
		const text = read(f)?.trim();
		if (text) {
			add('result', 'R', { source: rel(root, f), title: `Generated: ${path.basename(f)}`, text: cut(text, 800) });
		}
	}
	const results = items.filter((i) => i.kind === 'result');
	if (results.length > maxResults) {
		notes.push(`Only the first ${maxResults} of ${results.length} results are used.`);
		for (const r of results.slice(maxResults)) {
			items.splice(items.indexOf(r), 1);
		}
	}

	// The bibliography: what the paper can already cite.
	if (manuscriptFile) {
		const bibs: string[] = [];
		walk(root, path.dirname(manuscriptFile), /\.bib$/, bibs, 10);
		for (const b of bibs) {
			for (const m of (read(b) ?? '').matchAll(/@(\w+)\s*\{\s*([^,\s]+)\s*,([\s\S]*?)(?=\n@|$)/g)) {
				if (/^(comment|string|preamble)$/i.test(m[1])) {
					continue;
				}
				const title = bibField(m[3], 'title') ?? m[2];
				add('paper', 'P', { source: rel(root, b), title, text: title, key: m[2] });
			}
		}
	}

	// Keep the whole within what a small model can read: drop text from the end, never items.
	const budget = options.maxChars ?? 14_000;
	let total = items.reduce((s, i) => s + i.text.length, 0);
	for (const item of [...items].reverse()) {
		if (total <= budget) {
			break;
		}
		if (item.kind === 'result' && item.text.length > 300) {
			total -= item.text.length - 300;
			item.text = cut(item.text, 300);
		}
	}

	const sections = [...tex.replace(/(^|[^\\])%.*$/gm, '$1').matchAll(/\\section\*?\{([^}]*)\}/g)].map((m) => m[1].trim());
	return {
		version: 1,
		root,
		manuscript: manuscriptFile ? { file: rel(root, manuscriptFile), documentClass: /\\documentclass(?:\[[^\]]*\])?\{([^}]+)\}/.exec(tex)?.[1], sections } : undefined,
		items,
		notes,
	};
}

/** The materials as the author reads them, and as the model is given them. */
export function materialsMarkdown(m: Materials): string {
	const group = (kind: MaterialKind) => m.items.filter((i) => i.kind === kind);
	const block = (i: Material) => `### ${i.id}: ${i.title}\n*${i.source}*${i.kind === 'theorem' ? (i.proven ? ' · **proven in Lean**' : ' · **not yet proven** (sorry)') : ''}\n\n${i.text}\n`;
	const parts = [
		'# Materials for the draft',
		'',
		'What the draft is written from. Each item has an ID the outline must refer to. To add to it, write in `.theoremdesk/draft/notes.md`, then gather again.',
		'',
	];
	if (m.manuscript) {
		parts.push(`**Manuscript:** \`${m.manuscript.file}\`${m.manuscript.documentClass ? ` (${m.manuscript.documentClass})` : ''}. Sections in the template: ${m.manuscript.sections.join(', ') || 'none yet'}.`, '');
	}
	for (const [kind, heading] of [
		['brief', 'Brief'],
		['note', 'Notes'],
		['theorem', 'Lean results'],
		['result', 'Computed and numerical results'],
	] as [MaterialKind, string][]) {
		const items = group(kind);
		if (items.length) {
			parts.push(`## ${heading}`, '', ...items.map(block));
		}
	}
	const papers = group('paper');
	if (papers.length) {
		parts.push('## Bibliography', '', ...papers.map((p) => `- ${p.id}: ${p.title} (\`${p.key}\`)`), '');
	}
	if (m.notes.length) {
		parts.push('## Worth knowing', '', ...m.notes.map((n) => `- ${n}`), '');
	}
	return parts.join('\n');
}
