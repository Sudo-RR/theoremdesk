// Tests Draft the Paper, phase 1: the project's materials, the outline and
// its checks, and the command-line model adapters (with fake agents).

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const M = require('../out/draft/materials');
const O = require('../out/draft/outline');
const C = require('../out/cliModels');

function project() {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-draft-'));
	const w = (rel, text) => {
		fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
		fs.writeFileSync(path.join(root, rel), text);
	};
	w('.theoremdesk/project.json', JSON.stringify({ brief: 'Compute the period of the nonlinear pendulum with elliptic integrals, following Bender et al. on complex trajectories.' }));
	w('.theoremdesk/draft/notes.md', '# Notes for the draft\n\nStress that the formula is exact.\n');
	w('lean/Pendulum/Basic.lean', 'namespace Pendulum\n/-- Energy is conserved. -/\ntheorem energy_conserved (t : Nat) : t = t := by\n  sorry\n\ntheorem period_pos (x : Nat) : x + 1 > 0 := by\n  omega\nend Pendulum\n');
	w('lean/Attempts/Try.lean', 'theorem attempt : 1 = 1 := rfl\n');
	w('notebooks/02_pendulum.ipynb', JSON.stringify({ cells: [{ cell_type: 'markdown', source: ['# Pendulum period\n', 'SymPy and SciPy.'] }, { cell_type: 'code', source: 'print(1)', outputs: [{ output_type: 'stream', text: ['max relative difference: 3.1e-10\n'] }, { output_type: 'display_data', data: { 'image/png': 'xx', 'text/plain': '<Figure size 640x480>' } }] }] }));
	w('notebooks/empty.ipynb', JSON.stringify({ cells: [{ cell_type: 'code', source: 'x', outputs: [] }] }));
	w('manuscript/main.tex', '\\documentclass{revtex4-2}\n\\begin{document}\n\\begin{abstract}\nAbstract.\n\\end{abstract}\n\\section{Introduction}\n% \\section{Commented out}\n\\section{The period}\n\\bibliography{references}\n\\end{document}\n');
	w('manuscript/generated/period.tex', '3.1\\times 10^{-10}');
	w('manuscript/references.bib', '@article{bender2007complex,\n  title = {Complex trajectories of a simple {pendulum}},\n  year = {2007}\n}\n@comment{ignored}\n');
	return root;
}

test('materials: brief, notes, Lean results with proof status, results, bibliography', () => {
	const root = project();
	try {
		const m = M.gatherMaterials(root);
		const by = (id) => m.items.find((i) => i.id === id);
		assert.equal(by('B1').source, '.theoremdesk/project.json');
		assert.match(by('N1').text, /Stress that the formula is exact/);
		assert.equal(by('T1').leanName, 'Pendulum.energy_conserved');
		assert.equal(by('T1').proven, false);
		assert.match(by('T1').text, /^Energy is conserved\.\n\(t : Nat\) : t = t$/);
		assert.equal(by('T2').leanName, 'Pendulum.period_pos');
		assert.equal(by('T2').proven, true);
		assert.ok(!m.items.some((i) => i.leanName === 'attempt'), 'proof attempts are not results');
		assert.match(by('R1').title, /Notebook: Pendulum period/);
		assert.match(by('R1').text, /3\.1e-10/);
		assert.doesNotMatch(by('R1').text, /Figure size/, 'figure placeholders are skipped');
		assert.equal(by('R2').source, 'manuscript/generated/period.tex');
		assert.equal(by('P1').key, 'bender2007complex');
		assert.equal(by('P1').title, 'Complex trajectories of a simple pendulum');
		assert.deepEqual(m.manuscript, { file: 'manuscript/main.tex', documentClass: 'revtex4-2', sections: ['Introduction', 'The period'] });
		assert.ok(m.notes.some((n) => /empty\.ipynb has no saved outputs/.test(n)));
		const md = M.materialsMarkdown(m);
		assert.match(md, /### T1: theorem Pendulum\.energy_conserved\n\*lean\/Pendulum\/Basic\.lean\* · \*\*not yet proven\*\* \(sorry\)/);
		assert.match(md, /- P1: Complex trajectories of a simple pendulum \(`bender2007complex`\)/);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('materials stay within a small model\u2019s reach: long results are cut, never dropped', () => {
	const root = project();
	try {
		fs.writeFileSync(path.join(root, 'manuscript', 'generated', 'big.txt'), 'x'.repeat(5000));
		const m = M.gatherMaterials(root, { maxChars: 500 });
		const big = m.items.find((i) => i.source.endsWith('big.txt'));
		assert.ok(big && big.text.length < 400);
		assert.ok(m.items.some((i) => i.kind === 'theorem'));
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

function rawOutline(overrides = {}) {
	return {
		title: 'The pendulum period',
		summary: 'S.',
		sections: [
			{ title: 'Introduction', purpose: 'p', points: ['a'], uses: ['B1', 'X9'], subsections: [] },
			{ title: 'The period', purpose: 'p', points: ['b'], uses: ['R1'], subsections: [] },
			{ title: 'Conclusion', purpose: 'p', points: ['c'], uses: [], subsections: [] },
		],
		results: [
			{ label: 'thm:energy', kind: 'theorem', statement: 'Energy is conserved.', evidence: 'proven_in_lean', materials: ['T1'], lean_name: 'Pendulum.energy_conserved' },
			{ label: 'thm:pos', kind: 'lemma', statement: 'The period is positive.', evidence: 'argued', materials: [], lean_name: 'period_pos' },
			{ label: 'thm:ghost', kind: 'theorem', statement: 'Something.', evidence: 'proven_in_lean', materials: [], lean_name: 'Nowhere.ghost' },
			{ label: 'res:num', kind: 'numerical_result', statement: 'Agreement to 3.1e-10.', evidence: 'numerical', materials: ['R1'], lean_name: '' },
		],
		literature: {
			introduction: { hook: 'h', gap: 'g', queries: ['"nonlinear pendulum" AND period', 'x'] },
			related_work: [{ cluster: 'Approximations', queries: ['pendulum period approximation'], limitation: 'l', bridge: 'b' }],
			named_works: ['Bender et al. complex trajectories', 'Smith 1999 invented paper'],
		},
		figures: [{ figure_id: 'Period vs amplitude', objective: 'Period against amplitude.', materials: ['R1'] }],
		...overrides,
	};
}

test('outline checks: unknown materials, unproven Lean claims, invented papers, search phrases', () => {
	const root = project();
	try {
		const m = M.gatherMaterials(root);
		const { outline, corrections } = O.checkOutline(rawOutline(), m);
		assert.deepEqual(outline.sections[0].uses, ['B1']);
		const r = Object.fromEntries(outline.results.map((x) => [x.label, x]));
		assert.equal(r['thm:energy'].evidence, 'conjectured', 'its Lean proof still uses sorry');
		assert.equal(r['thm:pos'].evidence, 'proven_in_lean', 'a complete Lean proof is credited');
		assert.equal(r['thm:pos'].lean_name, 'Pendulum.period_pos');
		assert.deepEqual(r['thm:pos'].materials, ['T2']);
		assert.equal(r['thm:ghost'].evidence, 'argued');
		assert.equal(r['thm:ghost'].lean_name, '');
		assert.deepEqual(outline.literature.introduction.queries, ['nonlinear pendulum period']);
		assert.deepEqual(outline.literature.named_works, ['Bender et al. complex trajectories']);
		assert.equal(outline.figures[0].figure_id, 'fig_period_vs_amplitude');
		for (const expected of [/X9/, /still uses sorry/, /proven in Lean \(Pendulum\.period_pos\)/, /Nowhere\.ghost/, /Smith 1999/]) {
			assert.ok(corrections.some((c) => expected.test(c)), String(expected));
		}
		assert.throws(() => O.checkOutline(rawOutline({ sections: [{ title: 'Only' }] }), m), /at least two sections/);
		assert.throws(() => O.checkOutline(rawOutline({ literature: { introduction: { queries: [] }, related_work: [] } }), m), /search phrases/);
		const md = O.outlineMarkdown({ outline, corrections });
		assert.match(md, /\| `thm:pos` \| lemma \| The period is positive\. \| proven in Lean \(`Pendulum\.period_pos`\) \| T2 \|/);
		assert.match(md, /## Corrected by TheoremDesk/);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('the outline prompt: rules, a worked example, the materials, a strict schema; bad answers retried', async () => {
	const root = project();
	try {
		const m = M.gatherMaterials(root);
		const msgs = O.outlineMessages(m);
		assert.match(msgs[0].content, /mathematics and theoretical physics/);
		assert.match(msgs[0].content, /"proven_in_lean": only when a Lean result in the materials is marked proven/);
		assert.equal(msgs[1].role, 'user');
		assert.doesNotThrow(() => JSON.parse(msgs[2].content), 'the example answer is valid JSON');
		assert.match(msgs[3].content, /### T2: theorem Pendulum\.period_pos/);
		assert.match(O.outlineMessages(m, 'ml')[0].content, /machine-learning/);
		const walk = (s) => (s.type === 'object' ? (assert.equal(s.additionalProperties, false), assert.deepEqual(new Set(s.required), new Set(Object.keys(s.properties))), Object.values(s.properties).forEach(walk)) : s.type === 'array' ? walk(s.items) : undefined);
		walk(O.OUTLINE_SCHEMA.schema);
		const answers = ['{"title": "x"}', JSON.stringify(rawOutline())];
		const sent = [];
		const model = { model: 'fake', chat: async (messages, options) => (sent.push({ messages, options }), { content: answers.shift(), toolCalls: [], finishReason: 'stop' }) };
		const check = await O.generateOutline(model, m);
		assert.equal(check.outline.title, 'The pendulum period');
		assert.equal(sent[0].options.jsonSchema.name, 'paper_outline');
		assert.match(sent[1].messages.at(-1).content, /not usable: it needs a title and sections/);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

test('command-line agents: the conversation flattened, failures explained', () => {
	const { system, prompt } = C.flatten([
		{ role: 'system', content: 'RULES' },
		{ role: 'user', content: 'example in' },
		{ role: 'assistant', content: 'example out' },
		{ role: 'user', content: 'real in' },
		{ role: 'assistant', content: 'bad' },
		{ role: 'user', content: 'That answer was not usable: fix it' },
	]);
	assert.equal(system, 'RULES');
	assert.match(prompt, /^<example>\n<input>\nexample in\n<\/input>\n<answer>\nexample out\n<\/answer>\n<\/example>\n\n<request>\nreal in\n<\/request>\n\n<previous_answer>\nbad\n<\/previous_answer>\n\n<feedback>\nThat answer was not usable: fix it\n<\/feedback>/);
	assert.match(C.explainCliFailure('claude', 'Error: Invalid API key · Please run /login'), /isn't signed in\. Run `claude` once/);
	assert.match(C.explainCliFailure('codex', 'stream error: 429 Too Many Requests'), /usage limit/);
});

/** A fake agent: a small Node program, plus a .cmd wrapper on Windows (as npm installs them). */
function fakeAgent(dir, name, script) {
	const js = path.join(dir, `${name}.js`);
	fs.writeFileSync(js, script);
	if (process.platform === 'win32') {
		const cmd = path.join(dir, `${name}.cmd`);
		fs.writeFileSync(cmd, `@echo off\r\n"${process.execPath}" "${js}" %*\r\n`);
		return cmd;
	}
	const sh = path.join(dir, name);
	fs.writeFileSync(sh, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`);
	fs.chmodSync(sh, 0o755);
	return sh;
}

test('Claude Code adapter: print mode, no tools, the schema, structured_output read back', async () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td fake claude '));
	try {
		const exe = fakeAgent(
			dir,
			'claude',
			`const fs = require('fs'); let input = ''; process.stdin.on('data', (d) => (input += d)).on('end', () => {
				const a = process.argv.slice(2);
				const at = (f) => a[a.indexOf(f) + 1];
				fs.writeFileSync(${JSON.stringify(path.join(dir, 'seen.json'))}, JSON.stringify({ a, input, system: fs.readFileSync(at('--system-prompt-file'), 'utf8') }));
				process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: { ok: true, schema: JSON.parse(at('--json-schema')).type } }));
			});`,
		);
		const model = new C.CliJsonModel('claude', exe, { model: 'sonnet' });
		const reply = await model.chat([{ role: 'system', content: 'RULES "quoted" & <odd>' }, { role: 'user', content: 'Q' }], { jsonSchema: { name: 's', schema: { type: 'object', properties: { a: { type: 'string', description: 'x "y" z' } } } } });
		assert.deepEqual(JSON.parse(reply.content), { ok: true, schema: 'object' });
		const seen = JSON.parse(fs.readFileSync(path.join(dir, 'seen.json'), 'utf8'));
		assert.equal(seen.a[0], '-p');
		assert.equal(seen.a[seen.a.indexOf('--tools') + 1], '', 'every tool switched off');
		assert.ok(seen.a.includes('--no-session-persistence'));
		assert.equal(seen.a[seen.a.indexOf('--model') + 1], 'sonnet');
		assert.equal(seen.system, 'RULES "quoted" & <odd>');
		assert.match(seen.input, /<request>\nQ\n<\/request>/);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test('Codex adapter: exec, read-only, the schema file, the answer from -o; failures explained', async () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td fake codex '));
	try {
		const exe = fakeAgent(
			dir,
			'codex',
			`const fs = require('fs'); let input = ''; process.stdin.on('data', (d) => (input += d)).on('end', () => {
				const a = process.argv.slice(2);
				const at = (f) => a[a.indexOf(f) + 1];
				if (input.includes('FAIL')) { process.stderr.write('Error: 401 Unauthorized, please log in'); process.exit(1); }
				const schema = JSON.parse(fs.readFileSync(at('--output-schema'), 'utf8'));
				fs.writeFileSync(at('-o'), JSON.stringify({ args: a.filter((x) => !x.includes('td-codex')), schemaType: schema.type, sawRules: input.startsWith('RULES') }));
			});`,
		);
		const model = new C.CliJsonModel('codex', exe);
		const reply = JSON.parse((await model.chat([{ role: 'system', content: 'RULES' }, { role: 'user', content: 'Q' }], { jsonSchema: { name: 's', schema: { type: 'object' } } })).content);
		assert.deepEqual(reply.args.slice(0, 6), ['exec', '-', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only']);
		assert.equal(reply.schemaType, 'object');
		assert.ok(reply.sawRules);
		await assert.rejects(model.chat([{ role: 'user', content: 'FAIL' }]), /Codex isn't signed in/);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
