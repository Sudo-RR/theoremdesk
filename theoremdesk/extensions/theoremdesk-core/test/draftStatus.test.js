const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('path');
const { draftStatus } = require('../out/draft/status');
const { sectionHeader, sectionFileName } = require('../out/draft/sections');
const root = path.resolve('/project');
const dir = path.join(root, '.theoremdesk', 'draft');
const title = 'Oscillator period';
const outline = { title, sections: [{ title: 'Introduction' }, { title: 'Conclusion' }] };
const manuscript = '\\documentclass{article}\n\\begin{document}\n\\section{Introduction}\nA.\n\\section{Conclusion}\nB.\n\\end{document}';
function fixture() {
	const files = new Map();
	const set = (name, value) => files.set(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
	const statuses = () => Object.fromEntries(draftStatus(root, (file) => files.get(file)).map((s) => [s.id, s]));
	return { files, set, statuses, ready() { set('materials.json', { items: [], manuscript: { file: 'manuscript/main.tex' } }); set('outline.json', outline); files.set(path.join(root, 'manuscript', 'main.tex'), manuscript); } };
}
test('an empty project shows six stages with meaningful prerequisites', () => {
	const f = fixture(), s = f.statuses();
	assert.equal(Object.keys(s).length, 6);
	assert.equal(s.materials.status, 'ready');
	assert.equal(s.sections.status, 'waiting');
	f.set('materials.json', { items: [], manuscript: { file: 'manuscript/main.tex' } });
	assert.equal(f.statuses().outline.status, 'ready');
	assert.equal(f.statuses().sections.detail, 'Write the outline first');
});
test('the native views declare valid, existing activity-bar containers and icons', () => {
	const fs = require('fs');
	const manifest = require('../package.json');
	const containers = manifest.contributes.viewsContainers.activitybar;
	for (const container of containers) {
		assert.match(container.id, /^[a-zA-Z0-9_-]+$/, 'VS Code rejects dotted container IDs and silently falls back to Explorer');
		assert.ok(fs.existsSync(path.resolve(__dirname, '..', container.icon)));
	}
	for (const containerId of Object.keys(manifest.contributes.views)) { assert.ok(containers.some((c) => c.id === containerId)); }
	assert.ok(manifest.contributes.views['theoremdesk-drafting'].some((v) => v.id === 'theoremdesk.draft'));
});
test('corrupt and structurally invalid artifacts are flagged with recovery links', () => {
	const f = fixture(); f.set('materials.json', '{bad');
	assert.equal(f.statuses().materials.status, 'invalid');
	assert.match(f.statuses().materials.reason, /not valid JSON/);
	assert.ok(f.statuses().materials.artifacts.some((a) => a.file.endsWith('materials.json')));
	f.ready(); f.set('citations.json', [null]);
	assert.equal(f.statuses().literature.status, 'invalid');
	f.set('outline.json', { title, sections: [null] });
	assert.equal(f.statuses().outline.status, 'invalid');
});
test('saved sections resume only when their header matches the current outline', () => {
	const f = fixture(); f.ready();
	f.set(`sections/${sectionFileName(0, 'Introduction')}`, sectionHeader('Introduction') + '\\section{Introduction}\nA.');
	assert.equal(f.statuses().sections.status, 'partial');
	assert.match(f.statuses().sections.detail, /1 of 2 saved.*resume/);
	f.set(`sections/${sectionFileName(1, 'Conclusion')}`, sectionHeader('Old conclusion') + 'stale');
	assert.equal(f.statuses().sections.status, 'partial');
	f.set(`sections/${sectionFileName(1, 'Conclusion')}`, sectionHeader('Conclusion') + '\\section{Conclusion}\nB.');
	assert.equal(f.statuses().sections.status, 'saved');
});
test('an assembled draft does not mask an outline whose section titles have changed', () => {
	const f = fixture(); f.ready(); f.set('main.tex', manuscript); f.set('sections.md', '# Checks');
	assert.equal(f.statuses().sections.detail, 'Assembled draft saved');
	f.set('outline.json', { title, sections: [{ title: 'A new section' }] });
	assert.equal(f.statuses().sections.status, 'ready');
});
test('an old assembled proposal cannot mask a newly interrupted section rewrite', () => {
	const f = fixture(); f.ready();
	f.files.set(path.join(root, 'manuscript', 'main.tex'), manuscript);
	f.set('applied.tex', manuscript); f.set('author-text.json', []);
	f.set('main.tex', manuscript); f.set('sections.md', '# Old completed run');
	f.set(`sections/${sectionFileName(0, 'Introduction')}`, sectionHeader('Introduction') + '\\section{Introduction}\nA newer introduction.');
	assert.equal(f.statuses().sections.status, 'partial');
	assert.match(f.statuses().sections.detail, /1 of 2 saved/);
});
test('review checkpoints distinguish resumable, stale and applied proposals', () => {
	const f = fixture(); f.ready(); f.files.set(path.join(root, 'manuscript', 'main.tex'), manuscript);
	const review = { source: manuscript, text: manuscript + '\n', rounds: [{ round: 1 }], complete: false };
	f.set('review.json', review);
	assert.equal(f.statuses().review.status, 'partial');
	assert.match(f.statuses().review.detail, /resume/);
	f.files.set(path.join(root, 'manuscript', 'main.tex'), 'author changed the manuscript');
	assert.match(f.statuses().review.detail, /changed/);
	f.set('review.json', { ...review, complete: true }); f.files.set(path.join(root, 'manuscript', 'main.tex'), review.text);
	assert.equal(f.statuses().review.detail, 'Reviewed draft applied');
});
test('a manuscript path outside the project is never read by the panel', () => {
	const f = fixture(); f.ready(); f.set('materials.json', { items: [], manuscript: { file: '../private.tex' } });
	f.set('review.json', { source: manuscript, text: manuscript, rounds: [], complete: false });
	const reads = [];
	draftStatus(root, (file) => { reads.push(file); return f.files.get(file); });
	assert.ok(!reads.includes(path.resolve(root, '../private.tex')));
});
