// No model or network: exercise the real wizard creation handler and Git.
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const vscode = require('vscode');

exports.run = async function (ext, step) {
	if (process.env.TD_APP_TEST_STALE_HOME) {
		const tools = path.join(vscode.env.appRoot, '..', 'tools');
		const manifest = JSON.parse(fs.readFileSync(path.join(tools, 'bundled.json'), 'utf8'));
		const name = manifest.lean[0].replaceAll('/', '--').replaceAll(':', '---');
		const link = path.join(process.env.TD_APP_TEST_STALE_HOME, 'toolchains', name);
		const expected = fs.realpathSync(path.join(tools, 'lean', 'toolchains', name));
		let actual;
		for (let i = 0; i < 300; i++) {
			try { actual = fs.realpathSync(link); } catch {}
			if (actual?.toLowerCase() === expected.toLowerCase()) { break; }
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		step('a stale Lean junction is repaired without terminating the extension host', actual?.toLowerCase() === expected.toLowerCase() && fs.existsSync(path.join(link, 'bin')), { link, expected, actual });
		if (process.env.TD_APP_TEST_PREVIOUS_SOURCE) {
			const previous = process.env.TD_APP_TEST_PREVIOUS_SOURCE;
			step('migration preserves the previous toolchain source', fs.existsSync(path.join(previous, 'bin')) && fs.readFileSync(path.join(previous, 'sentinel.txt'), 'utf8').trim() === 'previous bundle fixture', previous);
		}
	}
	await vscode.commands.executeCommand('theoremdesk.newProjectWizard');
	const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'td-wizard-create-'));
	const replies = await ext.exports.testing.wizard({
		type: 'create', parent, name: 'example', openIn: 'this', addToLibrary: false,
		choices: { kind: 'paper', fieldId: 'classical', title: 'Synthetic period example', author: 'Test Author', template: 'aps-revtex', lean: true, notebooks: false, git: true },
		brief: 'Describe the supplied numerical example.', plan: { title: 'Synthetic period example', keywords: [], queries: [] }, picked: [], extra: [],
	});
	const created = replies.find((r) => r.type === 'created');
	step('wizard initializes a real Git repository with bundled tools', Boolean(created) && !created.gitError && fs.existsSync(path.join(parent, 'example/.git/HEAD')), { parent, created, errors: replies.filter((r) => r.type === 'error') });
	step('the new manuscript and Lean configuration are present', fs.existsSync(path.join(parent, 'example/manuscript/main.tex')) && fs.existsSync(path.join(parent, 'example/lean/lakefile.toml')), parent);
	const { execFile } = require('node:child_process');
	const command = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'where.exe') : 'which';
	const probe = await new Promise((resolve) => execFile(command, ['git'], { windowsHide: true }, (error, stdout, stderr) => resolve({ ok: !error, stdout, stderr })));
	step('child processes can find Git on the provisioned PATH', probe.ok, probe);
	assert.ok(created, 'wizard creation failed before reporting its outcome');
};
