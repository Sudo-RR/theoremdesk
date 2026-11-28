// Tests Draft the Paper, phase 2: the literature stage, with fake sources
// and a scripted model.

const assert = require('node:assert/strict');
const test = require('node:test');

const Lit = require('../out/draft/literature');

const paper = (id, title, year, extra = {}) => ({ source: 'arxiv', id, arxivId: id, title, authors: ['Smith, A.', 'Jones, B.'], abstract: `Abstract of ${title}.`, year, url: `https://arxiv.org/abs/${id}`, ...extra });

const outline = {
	title: 'T',
	summary: 'The pendulum period.',
	sections: [],
	results: [],
	literature: {
		introduction: { hook: 'Pendulums matter.', gap: 'Large amplitudes.', queries: ['nonlinear pendulum period'] },
		related_work: [
			{ cluster: 'Approximations', queries: ['pendulum period approximation'], limitation: 'They fail near 180 degrees.', bridge: 'We use the exact form.' },
			{ cluster: 'Empty', queries: [], limitation: '', bridge: '' },
		],
		named_works: ['Bender complex trajectories of a simple pendulum', 'A work nobody has'],
	},
	figures: [],
};

const materials = {
	version: 1,
	root: '/p',
	items: [
		{ id: 'B1', kind: 'brief', source: 'b', title: 'Brief', text: 'Compute the period of the nonlinear pendulum.' },
		{ id: 'P1', kind: 'paper', source: 'manuscript/references.bib', title: 'An existing paper', text: 'An existing paper', key: 'existing2020' },
	],
	notes: [],
};

/** A source answering from a table of query -> papers. */
function fakeSource(table) {
	const calls = [];
	return {
		id: 'arxiv',
		name: 'Fake',
		calls,
		async search(q) {
			calls.push(q);
			return table[q] ?? [];
		},
		async lookup() {
			return [];
		},
	};
}

const shared = paper('2001.00001', 'The nonlinear pendulum and its period', 2001);
const table = {
	'nonlinear pendulum period': [shared, paper('2002.00002', 'Elliptic integrals and the pendulum', 2002), paper('2030.00003', 'A paper from the future', 2030)],
	'pendulum period approximation': [shared, paper('2003.00004', 'Approximate formulas for the pendulum period', 2003)],
	'Bender complex trajectories of a simple pendulum': [paper('0609.0068', 'Complex trajectories of a simple pendulum', 2007, { authors: ['Bender, Carl M.'] })],
};

test('groups follow the outline: introduction, then each cluster with searches', () => {
	const groups = Lit.literatureGroups(outline, 'Brief.');
	assert.deepEqual(groups.map((g) => g.id), ['introduction', 'related_1']);
	assert.match(groups[0].context, /^Brief\.\n\nThe introduction needs foundational papers and reviews for this: Pendulums matter\. Large amplitudes\.$/);
	assert.match(groups[1].context, /Related work on Approximations\. They fail near 180 degrees\. We use the exact form\./);
});

test('findLiterature: searched per group, no repeats across groups, cutoff, named works, bibliography kept', async () => {
	const source = fakeSource(table);
	const rated = [];
	const model = {
		model: 'fake',
		async chat(messages) {
			const n = (messages.at(-1).content.match(/^\[\d+\]/gm) || []).length;
			rated.push(n);
			return { content: JSON.stringify({ ratings: Array.from({ length: n }, (_, i) => ({ id: i + 1, score: 3, reason: 'on topic' })) }), toolCalls: [], finishReason: 'stop' };
		},
	};
	const result = await Lit.findLiterature(outline, materials, { sources: [source], model, cutoffYear: 2025 });
	const ids = result.groups.map((g) => g.group.id);
	assert.deepEqual(ids, ['named', 'introduction', 'related_1', 'bibliography']);
	const titles = (id) => result.groups.find((g) => g.group.id === id).papers.map((p) => p.paper.title);
	assert.ok(!titles('introduction').includes('A paper from the future'), 'after the cutoff year');
	assert.ok(titles('introduction').includes('The nonlinear pendulum and its period'));
	assert.ok(!titles('related_1').includes('The nonlinear pendulum and its period'), 'already chosen for the introduction');
	assert.deepEqual(titles('named'), ['Complex trajectories of a simple pendulum']);
	assert.deepEqual(result.named, [{ work: 'Bender complex trajectories of a simple pendulum', found: 'Complex trajectories of a simple pendulum' }, { work: 'A work nobody has', found: undefined }]);
	const kept = result.groups.find((g) => g.group.id === 'bibliography').papers[0];
	assert.equal(kept.existingKey, 'existing2020');
	assert.ok(kept.selected);
	assert.ok(result.groups.flatMap((g) => g.papers).filter((p) => p.origin === 'search').every((p) => p.rating === 3 && p.selected));
	assert.ok(rated.length >= 2, 'the model rated each group');
	const md = Lit.literatureMarkdown(result);
	assert.match(md, /## Named in the materials but not found\n\n- A work nobody has/);
	assert.match(md, /- \[x\] \*\*3\*\* The nonlinear pendulum and its period \(Smith, A\. et al\., 2001\): \*on topic\*/);
});

test('without a model, the most similar are proposed', async () => {
	const result = await Lit.findLiterature(outline, materials, { sources: [fakeSource(table)] });
	const intro = result.groups.find((g) => g.group.id === 'introduction').papers;
	assert.ok(intro.every((p) => p.rating === undefined));
	assert.ok(intro.filter((p) => p.selected).length >= 1);
});

test('applyLiterature: new papers into the bibliography once, existing keys reused, citation map built', async () => {
	const result = await Lit.findLiterature(outline, materials, { sources: [fakeSource(table)] });
	const bib = '@article{existing2020,\n  title = {An existing paper},\n  year = {2020}\n}\n';
	const progress = [];
	const applied = await Lit.applyLiterature(result, bib, [], (d, t) => progress.push(`${d}/${t}`));
	assert.ok(applied.bib.startsWith(bib), 'the existing entries are kept as they were');
	assert.equal((applied.bib.match(/@misc\{smith2001nonlinear,/g) || []).length, 1);
	assert.ok(!applied.added.includes('existing2020'));
	const keys = applied.citations.map((c) => c.key);
	assert.equal(new Set(keys).size, keys.length, 'each paper once');
	assert.ok(keys.includes('existing2020'));
	const c = applied.citations.find((x) => x.key === 'smith2001nonlinear');
	assert.equal(c.section, 'introduction');
	assert.match(c.use, /^Introduction: foundations and context/);
	assert.equal(c.year, 2001);
	assert.equal(progress.at(-1), `${applied.citations.length}/${applied.citations.length}`);
	// Unticked papers stay out.
	for (const g of result.groups) g.papers.forEach((p) => (p.selected = false));
	assert.deepEqual((await Lit.applyLiterature(result, bib, [])).citations, []);
});

test('title matching for named works needs most of the name', () => {
	assert.ok(Lit.titleMatch('Bender complex trajectories', 'Complex trajectories of a simple pendulum', 'Bender, Carl M.') >= 0.6);
	assert.ok(Lit.titleMatch('Leaver 1985 analytic representation', 'Gravitational waves from binaries') < 0.3);
});

test('a one-word name cannot match an unrelated paper that shares the word', () => {
	assert.ok(Lit.titleMatch('Physlib', 'PHYSLIB: A C++ tensor class library', 'Budge 1991') < 0.6);
	assert.ok(Lit.titleMatch('Bender complex trajectories of a simple pendulum', 'Complex trajectories of a simple pendulum', 'Bender, Carl M. 2007') >= 0.6);
});

test('named works already in the bibliography are not searched again', async () => {
	const source = fakeSource({ Physlib: [paper('9101.0001', 'PHYSLIB: A C++ tensor class library', 1991)] });
	const withBib = { ...materials, items: [...materials.items, { id: 'P2', kind: 'paper', source: 'b', title: 'Physlib: a library of physics formalised in Lean', text: 'x', key: 'physlib' }] };
	const result = await Lit.findLiterature({ ...outline, literature: { introduction: { hook: '', gap: '', queries: [] }, related_work: [], named_works: ['Physlib', 'mathlib'] } }, withBib, { sources: [source] });
	assert.equal(result.named[0].found, 'Physlib: a library of physics formalised in Lean (already in your bibliography as physlib)');
	assert.ok(!source.calls.includes('Physlib'), 'not searched');
	assert.ok(!result.groups.some((g) => g.group.id === 'named' && g.papers.some((p) => /C\+\+/.test(p.paper.title))));
});
