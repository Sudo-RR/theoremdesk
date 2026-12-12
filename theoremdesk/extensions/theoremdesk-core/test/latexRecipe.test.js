const assert = require('node:assert/strict');
const test = require('node:test');
const { bundledLatexRecipe, BUNDLED_LATEX_RECIPE } = require('../out/latexRecipe');
test('a fresh profile uses the existing compiler through a direct executable, preserving Workshop defaults', () => {
	const preferences = { defaultTools: [{ name: 'pdflatex', command: 'pdflatex' }], defaultRecipes: [{ name: 'custom existing', tools: ['pdflatex'] }] };
	const plan = bundledLatexRecipe('C:/Program Files/TheoremDesk.exe', 'C:/app/scripts/compile_latex.js', 'C:/tools/tex', preferences);
	assert.equal(plan.defaultRecipe, 'first');
	assert.equal(plan.recipes[0].name, BUNDLED_LATEX_RECIPE);
	assert.deepEqual(plan.tools[0].args, ['C:/app/scripts/compile_latex.js', '%DOC_EXT%', 'C:/tools/tex']);
	assert.equal(plan.tools[0].env.ELECTRON_RUN_AS_NODE, '1');
	assert.equal(plan.recipes[1].name, 'custom existing');
	assert.equal(plan.tools[1].name, 'pdflatex');
	assert.equal(preferences.defaultTools.length, 1);
});
test('explicit user tools, recipes and default choices are never replaced', () => {
	for (const preferences of [{ defaultRecipe: 'latexmk' }, { defaultRecipe: 'first' }, { recipes: [] }, { tools: [{ name: 'mine', command: 'mine' }] }]) {
		assert.equal(bundledLatexRecipe('exe', 'runner', 'tex', preferences), undefined);
	}
});
test('an app-owned recipe refreshes moved paths without duplicates or removing other recipes', () => {
	const first = bundledLatexRecipe('old exe', 'old runner', 'old tex', {});
	const updated = bundledLatexRecipe('new exe', 'new runner', 'new tex', first);
	assert.equal(updated.tools.filter((t) => t.name === 'theoremdesk').length, 1);
	assert.equal(updated.recipes.filter((r) => r.name === BUNDLED_LATEX_RECIPE).length, 1);
	assert.equal(updated.tools[0].command, 'new exe');
});
test('default pdflatex and BibTeX tools use portable bundled paths without changing custom commands', () => {
	const path = require('path');
	const defaults = { defaultTools: [{ name: 'pdflatex', command: 'pdflatex' }, { name: 'bibtex', command: 'bibtex' }, { name: 'custom', command: 'mine' }] };
	const first = bundledLatexRecipe('exe', 'runner', 'old tex', defaults, 'win32');
	assert.equal(first.tools.find((t) => t.name === 'pdflatex').command, path.join('old tex', 'pdflatex.exe'));
	assert.equal(first.tools.find((t) => t.name === 'bibtex').command, path.join('old tex', 'bibtex.exe'));
	const updated = bundledLatexRecipe('exe', 'runner', 'new tex', first, 'win32');
	assert.equal(updated.tools.find((t) => t.name === 'pdflatex').command, path.join('new tex', 'pdflatex.exe'));
	assert.equal(updated.tools.find((t) => t.name === 'custom').command, 'mine');
	const linux = bundledLatexRecipe('exe', 'runner', '/tex', defaults, 'linux');
	assert.equal(linux.tools.find((t) => t.name === 'pdflatex').command, path.join('/tex', 'pdflatex'));
});
