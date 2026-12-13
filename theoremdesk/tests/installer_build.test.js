const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');

test('both installer targets reach finalization under errexit', (t) => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-installer-fixture-'));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	for (const dir of ['theoremdesk/installer', 'theoremdesk/tools', 'theoremdesk/.cache/tools', 'VSCode-win32-x64', 'vscode', 'bin']) { fs.mkdirSync(path.join(root, dir), { recursive: true }); }
	const write = (file, text) => fs.writeFileSync(path.join(root, file), text, { mode: 0o755 });
	fs.copyFileSync(path.join(__dirname, '../build_installer.sh'), path.join(root, 'theoremdesk/build_installer.sh'));
	fs.copyFileSync(path.join(__dirname, '../installer/prepare_model_pack.js'), path.join(root, 'theoremdesk/installer/prepare_model_pack.js'));
	write('theoremdesk/env.sh', 'export APP_NAME=TheoremDesk\n');
	write('theoremdesk/build.env', 'RELEASE_VERSION=test\n');
	write('theoremdesk/installer/prepare_installer.sh', '#!/usr/bin/env bash\nexit 0\n');
	// Replace only the expensive compiler, retaining the real orchestration and model pack.
	write('bin/npm', '#!/usr/bin/env bash\ncase "$*" in\n*user-setup) target=user ;;\n*system-setup) target=system ;;\n*) exit 0 ;;\nesac\nmkdir -p ".build/win32-x64/$target-setup"\nprintf "%s" "$target" > ".build/win32-x64/$target-setup/VSCodeSetup.exe"\n');
	const models = {};
	for (const key of ['chat-model', 'embedding-model']) {
		const data = Buffer.from(key), file = key + '.gguf';
		write('theoremdesk/.cache/tools/' + file, data);
		models[key] = { file, size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') };
	}
	write('theoremdesk/tools/tools.json', JSON.stringify({ 'win32-x64': models }));
	const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
	// Bash's exported path uses POSIX separators even on Windows.
	const posixPath = (file) => file.replace(/\\/g, '/').replace(/^([a-z]):/i, (_, drive) => '/' + drive.toLowerCase());
	const bin = posixPath(path.join(root, 'bin'));
	const nodeBin = posixPath(path.dirname(process.execPath));
	const run = (version = '') => spawnSync(bash, ['--noprofile', '--norc', '-c', 'export PATH="$TD_FIXTURE_BIN:$TD_NODE_BIN:$PATH"; bash theoremdesk/build_installer.sh both'], { cwd: root, encoding: 'utf8', env: { ...process.env, TD_FIXTURE_BIN: bin, TD_NODE_BIN: nodeBin, TD_INSTALLER_VERSION: version } });
	const result = run();
	assert.equal(result.status, 0, result.stdout + result.stderr);
	assert.equal(fs.readFileSync(path.join(root, 'assets/TheoremDeskUserSetup-x64-test.exe'), 'utf8'), 'user');
	assert.equal(fs.readFileSync(path.join(root, 'assets/TheoremDeskSetup-x64-test.exe'), 'utf8'), 'system');
	assert.ok(fs.existsSync(path.join(root, 'assets/TheoremDesk-AI/SHA256SUMS')));
	const labelled = run('test-preview-abc123');
	assert.equal(labelled.status, 0, labelled.stdout + labelled.stderr);
	assert.equal(fs.readFileSync(path.join(root, 'assets/TheoremDeskSetup-x64-test-preview-abc123.exe'), 'utf8'), 'system');
	assert.equal(fs.readFileSync(path.join(root, 'assets/TheoremDeskUserSetup-x64-test-preview-abc123.exe'), 'utf8'), 'user');
	assert.equal(run('../escape').status, 2);
});
