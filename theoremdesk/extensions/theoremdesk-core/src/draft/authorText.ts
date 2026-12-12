// Conservative ownership tracking for Draft the Paper. Existing sections
// belong to the author unless they match the last draft applied by the app.
// A manually changed generated section becomes author-owned as a whole.

export interface ManuscriptSection { title: string; tex: string; start: number; end: number }
export interface ManuscriptParts { prefix: string; body: string; suffix: string; sections: ManuscriptSection[] }

/** Mask LaTeX comments without changing source offsets. */
export const maskTexComments = (text: string) => text.replace(/(^|[^\\])%[^\r\n]*/gm, (s, before: string) => before + ' '.repeat(s.length - before.length));

export const titleKey = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Ordinary top-level sections, with balanced title braces and original bytes. */
export function manuscriptParts(text: string): ManuscriptParts {
	const masked = maskTexComments(text);
	const begin = masked.indexOf('\\begin{document}');
	if (begin < 0) { throw new Error('The manuscript has no \\begin{document}.'); }
	const after = Math.max(begin + 16, ...[...masked.matchAll(/\\end\{abstract\}|\\maketitle/g)].map((m) => m.index! + m[0].length));
	const tail = /\\(?:nocite|bibliographystyle|bibliography|printbibliography|appendix)\b|\\begin\{thebibliography\}|\\end\{document\}/.exec(masked.slice(after));
	const end = tail ? after + tail.index : text.length;
	const headings: { title: string; start: number }[] = [];
	const re = /\\section\*?(?:\[[^\]]*\])?\{/g;
	re.lastIndex = after;
	let match: RegExpExecArray | null;
	while ((match = re.exec(masked)) && match.index < end) {
		const start = re.lastIndex;
		let at = start, depth = 1;
		for (; at < end && depth; at++) {
			if (masked[at] === '\\') { at++; continue; }
			if (masked[at] === '{') { depth++; }
			if (masked[at] === '}') { depth--; }
		}
		if (depth) { throw new Error('A section title has unbalanced braces.'); }
		headings.push({ title: text.slice(start, at - 1), start: match.index });
		re.lastIndex = at;
	}
	const start = headings[0]?.start ?? end;
	return {
		prefix: text.slice(0, start), body: text.slice(start, end), suffix: text.slice(end),
		sections: headings.map((h, i) => ({ ...h, end: headings[i + 1]?.start ?? end, tex: text.slice(h.start, headings[i + 1]?.start ?? end).trimEnd() })),
	};
}

/** Preserve original sections and any edits made since the last application. */
export function authorSections(current: string, applied?: string, protectedBefore: string[] = []): ManuscriptSection[] {
	const old = applied ? manuscriptParts(applied).sections : [];
	const eol = (s: string) => s.replace(/\r\n/g, '\n');
	return manuscriptParts(current).sections.filter((s) =>
		protectedBefore.some((p) => eol(p) === eol(s.tex)) || !old.some((o) => eol(o.tex) === eol(s.tex)));
}

/** Byte-for-byte containment, including multiplicity, for ownership guards. */
export function retainsAuthorText(text: string, blocks: string[]): boolean {
	const needed = new Map<string, number>();
	for (const block of blocks.filter(Boolean)) { needed.set(block, (needed.get(block) ?? 0) + 1); }
	return [...needed].every(([block, count]) => text.split(block).length - 1 >= count);
}
