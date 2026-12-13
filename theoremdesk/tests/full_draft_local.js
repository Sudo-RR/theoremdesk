// Local-only integration smoke: a complete small mathematical manuscript.
// Runs generated Python in a new scratch project, as the offline suite does.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const assert = require('node:assert/strict');
const [out, resources] = process.argv.slice(2).map((p) => path.resolve(p));
const { LlamaServer, findLocalAi } = require(path.join(out, 'llm'));
const { dataDirectory } = require(path.join(out, 'tools'));
const { createAgentTools } = require(path.join(out, 'agentTools'));
const SE = require(path.join(out, 'draft/sections'));
const FG = require(path.join(out, 'draft/figures'));

async function main() {
	const resume = process.env.TD_FULL_DRAFT_RESUME;
	const root = resume ? path.resolve(resume) : fs.mkdtempSync(path.join(os.tmpdir(), 'td-full-local-'));
	assert.ok(root.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(root).startsWith('td-full-local-'), 'Use only this harness\'s temporary project');
	console.error(`Results: ${root}`);
	const wanted = { figure_id: 'fig_squares', objective: 'Plot only the four supplied pairs, with labelled axes. No interpolation or additional data.', materials: ['R1'] };
	const outline = {
		title: 'A supplied square-value series', summary: 'A numerical example consists of four supplied pairs. No Lean proof or general mathematical claim is supplied.',
		sections: ['Introduction', 'Supplied values', 'Conclusion'].map((title) => ({ title, purpose: 'Describe only the supplied example and its limitations.', points: ['Explain the supplied data without claiming a general theorem.'], uses: ['R1'], subsections: [] })),
		results: [{ label: 'res:squares', kind: 'numerical_result', statement: 'The supplied pairs are (0,0), (1,1), (2,4), (3,9).', evidence: 'numerical', materials: ['R1'], lean_name: '' }], figures: [wanted],
	};
	const materials = { version: 1, root, items: [{ id: 'R1', kind: 'result', title: 'Square-value series', source: 'supplied data', text: 'The supplied pairs are (0,0), (1,1), (2,4), (3,9). These are numerical example data. No experiment, error bound, Lean proof or general theorem is provided.' }], notes: [] };
	const ai = findLocalAi(path.join(resources, 'tools'), process.platform, dataDirectory(process.platform, process.env, os.homedir()));
	assert.ok(ai, 'bundled local model required');
	const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 30 * 60_000), started = Date.now();
	let server;
	try {
		server = await LlamaServer.start(ai.server, 'chat', ai.chat, { contextTokens: 16384 });
		const client = server.client();
		const python = path.join(resources, 'tools/python', process.platform === 'win32' ? 'python.exe' : 'bin/python3');
		const texRoot = path.join(resources, 'tools/tinytex/bin'), texBin = path.join(texRoot, fs.readdirSync(texRoot)[0]);
		const tools = createAgentTools({ root, python, texBin, sources: [] });
		const figureFile = 'figures/fig_squares.pdf', figurePath = path.join(root, figureFile);
		fs.mkdirSync(path.dirname(figurePath), { recursive: true });
		let script, run;
		const reuseFigure = resume && fs.existsSync(figurePath) && fs.existsSync(path.join(root, 'figure.py'));
		if (reuseFigure) {
			const previous = fs.readFileSync(path.join(root, 'main.tex'), 'utf8');
			script = { figure: wanted, code: fs.readFileSync(path.join(root, 'figure.py'), 'utf8'), caption: /\\caption\{([^}]*)\}/.exec(previous)?.[1] || 'Supplied square-value series.', warnings: [], notes: [] };
			run = 'Exit 0 (reused saved figure from the interrupted smoke run)';
		} else { script = await FG.writeFigureScript(client, outline, materials, wanted, undefined, abort.signal); }
		for (let attempt = 0; !reuseFigure && attempt < 2; attempt++) {
			assert.deepEqual(script.warnings, [], 'generated script requires safety review');
			fs.writeFileSync(path.join(root, 'figure.py'), script.code);
			run = await tools.find((t) => t.name === 'run_python').run({ code: FG.runnableScript(script.code, figurePath) }, abort.signal);
			if (/^Exit 0/.test(run) && fs.existsSync(figurePath) && fs.statSync(figurePath).size > 0) { break; }
			if (!attempt) { script = await FG.writeFigureScript(client, outline, materials, wanted, { code: script.code, error: run }, abort.signal); }
		}
		assert.match(run, /^Exit 0/); assert.ok(fs.statSync(figurePath).size > 0);
		const caption = FG.checkCaption(script.caption, FG.figureNumbers(outline, materials, wanted), false);
		const figure = FG.generatedFigure(outline, script, figureFile, 'figure.py', caption.caption); figure.section = 1; figure.runtimeNotes = FG.figureRuntimeNotes(run);
		const ctx = { outline, materials, citations: [], written: new Map(), figures: [figure] }, written = [];
		for (let index = 0; index < outline.sections.length; index++) {
			console.error(`Writing ${outline.sections[index].title}`);
			const saved = path.join(root, `section-${index}.tex`);
			const section = resume && fs.existsSync(saved)
				? { index, title: outline.sections[index].title, ...SE.checkSection(fs.readFileSync(saved, 'utf8'), ctx, index) }
				: await SE.writeSection(client, ctx, index, abort.signal);
			written.push(section); ctx.written.set(index, section.tex);
			fs.writeFileSync(path.join(root, `section-${index}.tex`), section.tex);
		}
		const abstract = await SE.writeAbstract(client, ctx, abort.signal);
		fs.writeFileSync(path.join(root, 'abstract.tex'), abstract.tex);
		if (SE.claimsLean(abstract.tex)) { assert.match(abstract.tex, /% TheoremDesk: no result is proven in Lean/, 'a detected Lean claim must be flagged'); }
		const compile = async (text) => {
			fs.writeFileSync(path.join(root, 'main.tex'), text);
			return tools.find((t) => t.name === 'compile_latex').run({ path: 'main.tex' }, abort.signal);
		};
		const result = await SE.compileAndFix(client, ctx, '\\documentclass{article}\n\\begin{document}\n\\begin{abstract}\n% Write the abstract here.\n\\end{abstract}\n\\end{document}\n', written, abstract.tex, compile, { fileName: 'main.tex', signal: abort.signal });
		assert.equal(result.compiled, true, result.report);
		assert.match(result.report, /^Compiled /);
		assert.ok(result.assembled.text.includes(`\\label{${figure.label}}`));
		assert.ok(result.assembled.text.includes(abstract.tex));
		assert.equal(SE.thinConclusion(result.written[2].tex, outline, 2), false);
		assert.doesNotMatch(result.assembled.text, /\\begin\{proof\}/);
		// Proof-word heuristics also flag discussion about why no proof exists.
		// Keep those warnings inspectable rather than interpreting them as factual claims.
		const report = { ok: true, root, resumed: Boolean(resume), seconds: Math.round((Date.now() - started) / 1000), sections: result.written.length, figure: figureFile, abstractChanges: abstract.changes, leanReviewFlag: SE.claimsLean(result.assembled.text), proofReviewFlags: SE.unsupportedProofs(result.assembled.text, outline.results), sectionChanges: result.written.map((s) => ({ title: s.title, changes: s.changes })), captionNotes: caption.notes, compilation: result.report };
		fs.writeFileSync(path.join(root, 'results.json'), JSON.stringify(report, null, 2));
		console.log(JSON.stringify(report, null, 2));
	} finally { clearTimeout(timer); server?.stop(); }
}
main().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
