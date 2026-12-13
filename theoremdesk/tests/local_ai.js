// The bundled local AI works offline: llama-server starts with each bundled
// model, the agent model answers and calls a tool when it should, and the
// embedding model ranks a relevant passage above unrelated ones.
//
// Usage: node local_ai.js <extension out dir> <app resources dir> [python pdf_text.py file.pdf]
// Prints one JSON object: { ok, steps: [{ name, ok, detail }] }.

const path = require('path');

const [out, resources, python, script, pdf] = process.argv.slice(2).map((p, i) => (i === 2 ? p : path.resolve(p)));
const { findLocalAi, LlamaServer, embeddingQuery } = require(path.join(out, 'llm.js'));

const steps = [];
const step = (name, ok, detail) => steps.push({ name, ok: Boolean(ok), detail });

async function main() {
	// The bundle, or (an installed TheoremDesk) the data folders its installer puts the models in.
	const { dataDirectory } = require(path.join(out, 'tools.js'));
	const ai = findLocalAi(path.join(resources, 'tools'), process.platform, dataDirectory(process.platform, process.env, require('os').homedir()));
	if (!ai) {
		step('the build bundles the local AI', false, 'no tools/ai/models.json');
		return;
	}
	step('the build bundles the local AI', true, `${ai.llamaVersion}; ${ai.chat.name}; ${ai.embedding.name}`);

	// --- Embeddings ---
	let embed;
	try {
		const t = Date.now();
		embed = await LlamaServer.start(ai.server, 'embedding', ai.embedding);
		step('the embedding model loads', true, `${((Date.now() - t) / 1000).toFixed(1)} s on ${embed.backend()}`);
		const client = embed.client();
		const passages = [
			'The Hamiltonian of a simple pendulum is H = p^2/(2 m l^2) - m g l cos(theta); its phase portrait has a separatrix between libration and rotation.',
			'Black holes emit thermal radiation at the Hawking temperature T = hbar c^3 / (8 pi G M k_B).',
			'The Riemann zeta function has trivial zeros at the negative even integers.',
		];
		const [q, ...docs] = await client.embed([embeddingQuery('What separates oscillation from full rotation of a pendulum?'), ...passages]);
		const scores = docs.map((d) => d.reduce((s, x, i) => s + x * q[i], 0));
		const best = scores.indexOf(Math.max(...scores));
		step('embeddings rank the relevant passage first', best === 0, `cosine ${scores.map((s) => s.toFixed(3)).join(', ')}; dimension ${q.length}`);

		// The literature database: read a real PDF with the bundled Python,
		// index it, and find the right passage by meaning.
		if (pdf) {
			const L = require(path.join(out, 'library.js'));
			const os = require('os');
			const fs = require('fs');
			const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-library-'));
			try {
				const pages = await L.pdfPages(python, script, pdf);
				const lib = new L.Library(dir);
				const t = Date.now();
				const entry = await lib.add({ title: 'Hamiltonian mechanics of the oscillator and pendulum', authors: ['TheoremDesk'], year: 2026, url: 'file:main.pdf' }, pages, client);
				const reopened = new L.Library(dir);
				const [hit] = await reopened.search('How does the period of a pendulum depend on a large amplitude?', client);
				step(
					'the literature database reads, indexes and searches a PDF',
					entry.text === 'pdf' && hit && /elliptic/i.test(hit.chunk.text),
					`${entry.pages} pages, ${entry.chunks} passages in ${((Date.now() - t) / 1000).toFixed(1)} s; best match (${hit?.score.toFixed(3)}, ${L.citeLabel(hit)}): "${hit?.chunk.text.replace(/\s+/g, ' ').slice(0, 90)}..."`,
				);
			} finally {
				fs.rmSync(dir, { recursive: true, force: true });
			}
		}
	} catch (error) {
		step('the embedding model loads', false, String(error.message || error));
	} finally {
		embed?.stop();
	}

	// --- Agent model ---
	let chat;
	try {
		const t = Date.now();
		chat = await LlamaServer.start(ai.server, 'chat', ai.chat, { contextTokens: 16384 });
		step('the agent model loads', true, `${((Date.now() - t) / 1000).toFixed(1)} s on ${chat.backend()}`);
		const client = chat.client();

		const t1 = Date.now();
		const answer = await client.chat([{ role: 'user', content: 'What is the derivative of x^3 with respect to x? Answer with the expression only.' }], {
			thinking: false,
			maxTokens: 64,
			temperature: 0,
		});
		const tokens = answer.usage?.completion_tokens ?? 0;
		const seconds = (Date.now() - t1) / 1000;
		step('the agent model answers', /3\s*\*?\s*x\s*\^?\s*2|3x²/.test(answer.content), `"${answer.content.slice(0, 80)}" (${tokens} tokens in ${seconds.toFixed(1)} s)`);

		const tools = [
			{
				type: 'function',
				function: {
					name: 'search_literature',
					description: 'Search arXiv, INSPIRE-HEP, zbMATH, Crossref and OpenAlex for papers.',
					parameters: { type: 'object', properties: { query: { type: 'string', description: 'Search terms' } }, required: ['query'] },
				},
			},
		];
		const call = await client.chat(
			[
				{ role: 'system', content: 'You are a research assistant in TheoremDesk. Use the tools to find papers.' },
				{ role: 'user', content: 'Find papers about the large N limit of superconformal field theories.' },
			],
			{ tools, thinking: false, maxTokens: 256, temperature: 0 },
		);
		const tc = call.toolCalls[0];
		let args = {};
		try {
			args = JSON.parse(tc?.function.arguments ?? '{}');
		} catch {
			// reported below
		}
		step(
			'the agent model calls a tool with valid arguments',
			tc?.function.name === 'search_literature' && typeof args.query === 'string' && /large\s*n|superconformal/i.test(args.query),
			tc ? `${tc.function.name}(${tc.function.arguments})` : `no tool call; said "${call.content.slice(0, 120)}"`,
		);

		// A short agent session: it must find and read a project file with its
		// tools, then answer from it.
		const { runAgent, AGENT_SYSTEM } = require(path.join(out, 'agent.js'));
		const { createAgentTools } = require(path.join(out, 'agentTools.js'));
		const fs = require('fs');
		const os = require('os');
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-agent-'));
		try {
			fs.writeFileSync(path.join(root, 'notes.md'), '# Notes\nThe measured damping coefficient of the rig is gamma = 0.0437 per second.\n');
			const tools = createAgentTools({ root, python: python || 'python', sources: [] }).filter((t) => ['list_files', 'read_file'].includes(t.name));
			const messages = [
				{ role: 'system', content: AGENT_SYSTEM },
				{ role: 'user', content: 'What damping coefficient do my notes give? Look in the project files.' },
			];
			const used = [];
			const t2 = Date.now();
			const reply = await runAgent(client, messages, tools, { thinking: false, maxSteps: 6, onEvent: (e) => e.type === 'tool-start' && used.push(e.name) });
			step(
				'the agent reads project files with its tools and answers from them',
				used.includes('read_file') && /0\.0437/.test(reply),
				`tools ${used.join(' → ') || 'none'}; ${((Date.now() - t2) / 1000).toFixed(0)} s: "${reply.replace(/\s+/g, ' ').slice(0, 120)}"`,
			);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}

		// The startup wizard: check a brief and plan a search with the local
		// model, then write a project whose manuscript compiles.
		const W = require(path.join(out, 'wizard.js'));
		const choices = { kind: 'paper', fieldId: 'classical', title: '', author: 'Test Author', template: 'aps-revtex', journal: 'Physical Review Research', lean: false, notebooks: true, git: false };
		const t3 = Date.now();
		const vague = await W.reviewBrief(client, choices, 'I want to study pendulums.');
		const brief = 'I want to compute the period of the nonlinear pendulum at large amplitude with elliptic integrals and compare it with numerical integration of Hamilton\'s equations.';
		const plan = await W.planSearch(client, choices, brief);
		step(
			'the wizard checks a brief and plans a literature search (local model)',
			!vague.clear && vague.questions.length > 0 && plan.queries.length > 0 && plan.arxivCategories.every((c) => W.FIELDS.find((f) => f.id === 'classical').arxiv.includes(c)),
			`${((Date.now() - t3) / 1000).toFixed(0)} s; asked "${vague.questions[0] ?? ''}"; searches: ${plan.queries.map((q) => q.query).join(' | ')}`,
		);
		const fs2 = require('fs');
		const os2 = require('os');
		const { execFileSync } = require('child_process');
		const base = fs2.mkdtempSync(path.join(os2.tmpdir(), 'td-wizard-'));
		try {
			const papers = [{ source: 'arxiv', id: 'p', arxivId: 'math-ph/0609068', title: 'Complex trajectories of a simple pendulum', authors: ['Bender, Carl M.', 'Holm, Darryl D.'], abstract: '', year: 2007, journal: 'J. Phys. A', volume: '40', pages: 'F81--F89', url: 'https://arxiv.org/abs/math-ph/0609068' }];
			const written = W.writeProject({ choices: { ...choices, title: plan.title }, brief, plan, papers, latexTemplates: path.join(out, '..', 'latex-templates'), journals: require(path.join(out, '..', 'data', 'journals.json')), toolchain: 'leanprover/lean4:v4.36.0' }, path.join(base, 'pendulum'));
			const binRoot = path.join(resources, 'tools', 'tinytex', 'bin');
			const bin = path.join(binRoot, fs2.readdirSync(binRoot)[0]);
			const exe = (n) => path.join(bin, process.platform === 'win32' ? `${n}.exe` : n);
			const cwd = path.dirname(written.manuscript);
			for (const [cmd, args] of [['pdflatex', ['-interaction=nonstopmode', '-halt-on-error', 'main']], ['bibtex', ['main']], ['pdflatex', ['-interaction=nonstopmode', '-halt-on-error', 'main']], ['pdflatex', ['-interaction=nonstopmode', '-halt-on-error', 'main']]]) {
				execFileSync(exe(cmd), args, { cwd, stdio: 'pipe' });
			}
			const bbl = fs2.readFileSync(path.join(cwd, 'main.bbl'), 'latin1');
			const undefinedRefs = (fs2.readFileSync(path.join(cwd, 'main.log'), 'latin1').match(/Citation .* undefined/g) || []).length;
			step('the wizard writes a project whose manuscript compiles with its reading list', fs2.existsSync(path.join(cwd, 'main.pdf')) && bbl.includes(written.keys[0]?.key ?? '(none)') && undefinedRefs === 0, `${written.files.length} files; key ${written.keys[0]?.key}; ${undefinedRefs} undefined citations`);
		} finally {
			fs2.rmSync(base, { recursive: true, force: true });
		}

		// Draft the Paper, phase 1: materials and an outline of the reference
		// project (its notebooks already run by the offline test).
		if (pdf) {
			const D = require(path.join(out, 'draft', 'materials.js'));
			const OL = require(path.join(out, 'draft', 'outline.js'));
			const project = path.dirname(path.dirname(pdf));
			const materials = D.gatherMaterials(project);
			const t4 = Date.now();
			const { outline, corrections } = await OL.generateOutline(client, materials);
			const ids = new Set(materials.items.map((i) => i.id));
			const sorry = materials.items.filter((i) => i.kind === 'theorem' && !i.proven).map((i) => i.leanName);
			// Every number the outline states must be one in the materials (by value, whatever the format).
			const numbers = (s) => (s.match(/-?\d+(?:\.\d+)?(?:\s*(?:e|E|\\times\s*10\^\{?|×\s*10\^?)\s*-?\d+\}?)?/g) || []).map((n) => Number(n.replace(/\s*(?:\\times\s*10\^\{?|×\s*10\^?)\s*(-?\d+)\}?/, 'e$1'))).filter((n) => Number.isFinite(n) && Math.abs(n) > 0 && (Math.abs(n) < 1e-3 || !Number.isInteger(n)));
			const known = numbers(materials.items.map((i) => i.text).join(' '));
			const stated = outline.results.flatMap((r) => numbers(r.statement));
			const unknown = stated.filter((n) => !known.some((k) => Math.abs(k - n) <= Math.abs(n) * 0.05));
			step(
				'Draft the Paper: an outline of the reference project, faithful to its materials (local model)',
				outline.sections.length >= 3 &&
					!outline.results.some((r) => r.evidence === 'proven_in_lean' && sorry.includes(r.lean_name)) &&
					outline.results.every((r) => r.materials.every((m) => ids.has(m))) &&
					unknown.length === 0,
				`${((Date.now() - t4) / 1000).toFixed(0)} s; ${outline.sections.length} sections (${outline.sections.map((s) => s.title).join(' | ')}); ${outline.results.length} results (${outline.results.map((r) => `${r.label}: ${r.evidence}`).join(', ')}); numbers stated ${stated.length}, not in the materials ${unknown.length ? unknown.join(', ') : 'none'}; ${corrections.length} corrections`,
			);

			// The figures: the manuscript's kept, and one the outline asks for
			// made by a script the model writes, run with TheoremDesk's Python as
			// Make the Figures runs it (fixed once if it fails).
			const FG = require(path.join(out, 'draft', 'figures.js'));
			const { createAgentTools } = require(path.join(out, 'agentTools.js'));
			const fsF = require('fs');
			const manuscriptFile = path.join(project, materials.manuscript.file);
			// As the command does: the project's notebooks, and the files each one names.
			const { projectNotebooks } = FG;
			const notebooks = projectNotebooks(project);
			const notebookTexts = new Map(notebooks.map((s) => [s, fsF.readFileSync(path.join(project, s), 'utf8')]));
			const mentions = (s, file) => notebookTexts.get(s)?.includes(path.basename(file)) ?? false;
			const existing = FG.manuscriptFigures(fsF.readFileSync(manuscriptFile, 'utf8'), materials, (file) => notebooks.find((s) => mentions(s, file)), mentions);
			const plan = FG.planFigures(outline, existing);
			// Always make one, to test it: what the outline still needs, else its first figure, else a plot of the pendulum's period.
			const pendulum = materials.items.find((i) => /pendulum/i.test(i.source) && i.kind === 'result');
			const wanted = plan.toMake[0] ?? (outline.figures[0] && { ...outline.figures[0], figure_id: `${outline.figures[0].figure_id}_check` }) ?? { figure_id: 'fig_period_check', objective: 'The pendulum period against amplitude, relative to the small-angle period.', materials: pendulum ? [pendulum.id] : [] };
			const t6 = Date.now();
			const runPython = createAgentTools({ root: project, python, sources: [] }).find((t) => t.name === 'run_python');
			const figFile = `figures/${wanted.figure_id}.pdf`;
			const figOut = path.join(path.dirname(manuscriptFile), figFile);
			const runScript = async (s) => {
				fsF.rmSync(figOut, { force: true });
				const output = await runPython.run({ code: FG.runnableScript(s.code, figOut) }, new AbortController().signal);
				return { ok: /^Exit 0/.test(output) && fsF.existsSync(figOut) && fsF.statSync(figOut).size > 0, output };
			};
			let script = await FG.writeFigureScript(client, outline, materials, wanted);
			let ran = await runScript(script);
			let fixed = false;
			if (!ran.ok) {
				script = await FG.writeFigureScript(client, outline, materials, wanted, { code: script.code, error: ran.output });
				ran = await runScript(script);
				fixed = true;
			}
			// Kept for a look: the last script and what running it printed.
			fsF.writeFileSync(path.join(require('os').tmpdir(), 'td-draft-figure-last.py'), `${script.code}\n\n# ---- output of the last run\n${ran.output.split('\n').map((l) => `# ${l}`).join('\n')}\n`);
			const caption = FG.checkCaption(script.caption, FG.figureNumbers(outline, materials, wanted), outline.results.some((x) => x.evidence === 'proven_in_lean'));
			const made = ran.ok ? FG.generatedFigure(outline, script, figFile, `.theoremdesk/draft/figures/${wanted.figure_id}.py`, caption.caption) : undefined;
			const plotNotes = FG.figureRuntimeNotes(ran.output);
			if (made) { made.runtimeNotes = plotNotes; }
			step(
				'Draft the Paper: a figure made by a script the model writes, run with the bundled Python (local model)',
				ran.ok && script.warnings.length === 0 && plan.figures.every((f) => f.materials.length > 0),
				`${((Date.now() - t6) / 1000).toFixed(0)} s; ${wanted.figure_id}${fixed ? ' (fixed once)' : ''}; ${ran.ok ? `${fsF.statSync(figOut).size} bytes` : `failed: ${ran.output.slice(-300)}`}; kept from the manuscript: ${plan.figures.map((f) => `${f.label} (${f.materials.join(', ') || 'no materials'}; section ${f.section + 1})`).join(', ') || 'none'}; warnings: ${script.warnings.join(' | ') || 'none'}; notes: ${[...script.notes, ...caption.notes, ...plotNotes].join(' | ') || 'none'}; caption: "${caption.caption.slice(0, 120)}"`,
			);
			const figures = [...plan.figures, ...(made ? [made] : [])];

			// Phase 3: write the section that presents the most results, check
			// it, and compile the manuscript with it, fixing errors as the
			// command does (in a copy of the manuscript folder).
			const SE = require(path.join(out, 'draft', 'sections.js'));
			const citations = materials.items.filter((i) => i.kind === 'paper' && i.key).map((i) => ({ key: i.key, title: i.title, authors: [], year: 0, venue: '', use: 'Background', section: 'introduction', abstract: '' }));
			const ctx = { outline, materials, citations, written: new Map(), figures };
			const presents = (s) => outline.results.filter((r) => r.materials.some((m) => s.uses.includes(m))).length;
			// A body section (not the introduction or conclusion, which draw on everything).
			const body = outline.sections.map((s, i) => i).filter((i) => i > 0 && i < outline.sections.length - 1 && !/conclu|discuss|summary|outlook/i.test(outline.sections[i].title));
			const index = (body.length ? body : [0]).reduce((best, i) => (presents(outline.sections[i]) > presents(outline.sections[best]) ? i : best), (body.length ? body : [0])[0]);
			// The made figure goes in this section, to test placing it and compiling with it.
			if (made) {
				made.section = index;
			}
			const placedHere = figures.filter((f) => f.section === index).map((f) => f.label);
			const t5 = Date.now();
			const section = await SE.writeSection(client, ctx, index);
			const manuscript = path.join(project, materials.manuscript.file);
			const fs3 = require('fs');
			const texRoot = path.join(resources, 'tools', 'tinytex', 'bin');
			const texBin = path.join(texRoot, fs3.readdirSync(texRoot)[0]);
			const compile = async (text) => {
				const temp = fs3.mkdtempSync(path.join(require('os').tmpdir(), 'td-draft-compile-'));
				try {
					fs3.cpSync(path.dirname(manuscript), path.join(temp, 'manuscript'), { recursive: true });
					fs3.writeFileSync(path.join(temp, 'manuscript', path.basename(manuscript)), text);
					const tool = createAgentTools({ root: temp, python: '', sources: [], texBin }).find((t) => t.name === 'compile_latex');
					return await tool.run({ path: `manuscript/${path.basename(manuscript)}` });
				} finally {
					fs3.rmSync(temp, { recursive: true, force: true });
				}
			};
			const compiled = await SE.compileAndFix(client, ctx, fs3.readFileSync(manuscript, 'utf8'), [section], undefined, compile, { fileName: path.basename(manuscript) });
			const final = compiled.written[0];
			const labels = [...final.tex.matchAll(/\\label\{([^}]+)\}/g)].map((m) => m[1]).filter((l) => outline.results.some((r) => r.label === l));
			const passed = compiled.compiled === true && !final.problem && /^\\section\{/.test(final.tex) && labels.length > 0 && placedHere.every((l) => final.tex.includes(`\\label{${l}}`));
			// Kept for a look when it fails: the section and the manuscript as assembled.
			const kept = path.join(require('os').tmpdir(), 'td-draft-section-failed.tex');
			if (!passed) {
				fs3.writeFileSync(kept, `${final.tex}\n%%%%%%%% the assembled manuscript\n${compiled.assembled.text}`);
			} else {
				// The last passing section too, to read what the model wrote.
				fs3.writeFileSync(path.join(require('os').tmpdir(), 'td-draft-section-last.tex'), final.tex);
			}
			step(
				'Draft the Paper: a section written, checked and compiled into the manuscript (local model)',
				passed,
				`${passed ? '' : `(saved in ${kept}) `}${((Date.now() - t5) / 1000).toFixed(0)} s; "${final.title}", ${final.tex.split('\n').length} lines; results stated: ${labels.join(', ') || 'none'}; figures placed: ${placedHere.filter((l) => final.tex.includes(`\\label{${l}}`)).join(', ') || 'none'} of ${placedHere.join(', ') || 'none'}; ${compiled.compiled ? 'compiles' : `does not compile: ${compiled.report.slice(0, 200)}`}; checks: ${final.changes.join(' | ') || 'nothing to correct'}`,
			);
		}
	} catch (error) {
		step('the agent model loads', false, String(error.message || error));
	} finally {
		chat?.stop();
	}
}

main()
	.catch((error) => step('local AI test', false, String(error.stack || error)))
	.finally(() => {
		console.log(JSON.stringify({ ok: steps.length > 0 && steps.every((s) => s.ok), steps }, null, 1));
	});
