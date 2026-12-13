const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const { control: rewriteControl, prepareLinux, prepareDeb } = require('../installer/prepare_linux');

const control = 'Package: @@NAME@@\nVersion: 1.143.17939\nDepends: libc6 (>= 2.28)\nMaintainer: Microsoft Corporation <vscode-linux@microsoft.com>\nHomepage: https://code.visualstudio.com/\nProvides: visual-studio-@@NAME@@\nDescription: Code editing\n Visual Studio Code description.\n';
const spec = 'Name: @@NAME@@\nSummary: Code editing\nVendor: Microsoft\nPackager: Microsoft\nURL: https://code.visualstudio.com\nRequires: libc\n%description\nVisual Studio Code.\n%define _build_id_links none\n%install\nmkdir example\n%post\nvscode_copilot_link install\n# Microsoft repository\n%postun\nvscode_copilot_link remove\n%files\n%{_datadir}/%{name}\n';
function fixture(t) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-linux-metadata-'));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	return root;
}

test('Linux source packaging owns its metadata and excludes foreign repository and Copilot hooks', (t) => {
	const root = fixture(t), linux = path.join(root, 'resources/linux');
	fs.mkdirSync(path.join(linux, 'debian'), { recursive: true }); fs.mkdirSync(path.join(linux, 'rpm'));
	const c = path.join(linux, 'debian/control.template'), s = path.join(linux, 'rpm/code.spec.template');
	fs.writeFileSync(c, control); fs.writeFileSync(s, spec);
	prepareLinux(root);
	assert.match(fs.readFileSync(c, 'utf8'), /libc6 \(>= 2.34\), libstdc\+\+6 \(>= 12\), git/);
	const stronger = rewriteControl(control.replace('libc6 (>= 2.28)', 'libc6 (>= 2.39), libstdc++6 (>= 14)'));
	assert.match(stronger, /libc6 \(>= 2.39\), libstdc\+\+6 \(>= 14\)/);
	assert.equal((stronger.match(/libc6 /g) || []).length, 1);
	assert.doesNotMatch(fs.readFileSync(c, 'utf8'), /Microsoft|Visual Studio|visual-studio/);
	assert.match(fs.readFileSync(s, 'utf8'), /Vendor: TheoremDesk/);
	assert.doesNotMatch(fs.readFileSync(s, 'utf8'), /Microsoft|vscode_copilot|https:\/\/code\./);
	for (const name of ['postinst', 'postrm', 'prerm', 'templates']) {
		assert.doesNotMatch(fs.readFileSync(path.join(linux, 'debian', name + '.template'), 'utf8'), /microsoft|copilot|apt-config|gpg|sources\.list/i);
	}
	const before = fs.readFileSync(s, 'utf8'); prepareLinux(root);
	assert.equal(fs.readFileSync(s, 'utf8'), before);
	fs.writeFileSync(s, 'unknown RPM template');
	const previousControl = fs.readFileSync(c, 'utf8');
	assert.throws(() => prepareLinux(root), /Unknown RPM/);
	assert.equal(fs.readFileSync(c, 'utf8'), previousControl);
});

test('Debian repacking refuses other products and removes inherited questions and hooks', (t) => {
	const root = fixture(t), meta = path.join(root, 'DEBIAN'); fs.mkdirSync(meta);
	fs.writeFileSync(path.join(meta, 'control'), control.replace('@@NAME@@', 'code'));
	assert.throws(() => prepareDeb(root), /another Debian package/);
	fs.writeFileSync(path.join(meta, 'control'), control.replaceAll('@@NAME@@', 'theoremdesk'));
	fs.writeFileSync(path.join(meta, 'postrm'), 'rm -f /etc/apt/microsoft.gpg');
	prepareDeb(root);
	assert.equal(fs.readFileSync(path.join(meta, 'templates'), 'utf8'), '');
	assert.doesNotMatch(fs.readFileSync(path.join(meta, 'postrm'), 'utf8'), /microsoft|apt|copilot/i);
	assert.match(fs.readFileSync(path.join(meta, 'postinst'), 'utf8'), /\/usr\/bin\/theoremdesk/);
});

test('native package hooks preserve another editor, signing key and user data while removing app-local cache', { skip: process.platform === 'win32' }, (t) => {
	const root = fixture(t), payload = path.join(root, 'payload'), meta = path.join(payload, 'DEBIAN');
	fs.mkdirSync(meta, { recursive: true }); fs.writeFileSync(path.join(meta, 'control'), control.replaceAll('@@NAME@@', 'theoremdesk'));
	prepareDeb(payload);
	const isolated = path.join(root, 'isolated');
	for (const dir of ['usr/bin', 'usr/share/theoremdesk/bin', 'usr/share/theoremdesk/resources/app/node-compile-cache', 'etc/apt', 'home/researcher', 'stubs']) { fs.mkdirSync(path.join(isolated, dir), { recursive: true }); }
	for (const name of ['usr/bin/code', 'etc/apt/microsoft.gpg', 'home/researcher/paper.tex', 'usr/share/theoremdesk/resources/app/node-compile-cache/runtime']) { fs.writeFileSync(path.join(isolated, name), 'preserve'); }
	for (const command of ['update-alternatives', 'update-desktop-database', 'update-mime-database']) { fs.writeFileSync(path.join(isolated, 'stubs', command), '#!/bin/sh\nexit 0\n', { mode: 0o755 }); }
	for (const [name, action] of [['postinst', 'configure'], ['prerm', 'remove'], ['postrm', 'remove']]) {
		const script = fs.readFileSync(path.join(meta, name), 'utf8').replaceAll('/usr/', isolated + '/usr/').replaceAll('/etc/', isolated + '/etc/');
		const file = path.join(root, name + '.sh'); fs.writeFileSync(file, script);
		const result = cp.spawnSync('sh', [file, action], { encoding: 'utf8', env: { ...process.env, PATH: path.join(isolated, 'stubs') + ':' + process.env.PATH } });
		assert.equal(result.status, 0, result.stderr);
	}
	for (const name of ['usr/bin/code', 'etc/apt/microsoft.gpg', 'home/researcher/paper.tex']) { assert.equal(fs.readFileSync(path.join(isolated, name), 'utf8'), 'preserve'); }
	assert.equal(fs.existsSync(path.join(isolated, 'usr/share/theoremdesk/resources/app/node-compile-cache')), false);
});
