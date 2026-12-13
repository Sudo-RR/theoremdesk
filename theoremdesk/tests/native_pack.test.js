const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const { prepareNative } = require('../installer/prepare_native');

function temporary(t) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-native-pack-'));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	return root;
}

test('native offline installer uses the existing verified copier and the core data directory', (t) => {
	const root = temporary(t), resources = path.join(root, 'app with spaces/resources');
	const out = path.join(resources, 'app/extensions/theoremdesk.theoremdesk-core/out');
	fs.mkdirSync(out, { recursive: true });
	const data = path.join(root, 'account data');
	fs.writeFileSync(path.join(out, 'tools.js'), `exports.dataDirectory = () => ${JSON.stringify(data)};`);
	prepareNative(resources, 'linux-x64', path.dirname(resources));
	const tools = path.join(resources, 'tools');
	assert.equal(fs.readFileSync(path.join(tools, 'prepare_model_pack.js'), 'utf8'), fs.readFileSync(path.join(__dirname, '../installer/prepare_model_pack.js'), 'utf8'));
	const source = path.join(root, 'offline pack'); fs.mkdirSync(source);
	const models = Object.fromEntries(['chat-model', 'embedding-model'].map(key => {
		const file = key + '.gguf', bytes = Buffer.from(key);
		fs.writeFileSync(path.join(source, file), bytes);
		return [key, { file, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }];
	}));
	fs.writeFileSync(path.join(tools, 'tools-manifest.json'), JSON.stringify({ [process.platform + '-' + process.arch]: models }));
	const cli = path.join(tools, 'install_ai_pack.js');
	const result = cp.spawnSync(process.execPath, [cli, source], { encoding: 'utf8' });
	assert.equal(result.status, 0, result.stderr);
	assert.equal(fs.readFileSync(path.join(data, 'models/chat-model.gguf'), 'utf8'), 'chat-model');
	assert.match(result.stdout, /verified offline models installed/);
	fs.writeFileSync(path.join(source, 'embedding-model.gguf'), 'corrupt');
	const rejected = cp.spawnSync(process.execPath, [cli, source], { encoding: 'utf8' });
	assert.equal(rejected.status, 1);
	assert.equal(fs.readFileSync(path.join(data, 'models/embedding-model.gguf'), 'utf8'), 'embedding-model');
});

test('native preview launchers preserve spaces and refuse resources outside the preview', (t) => {
	const root = temporary(t);
	for (const platform of ['linux-x64', 'darwin-arm64']) {
		const app = path.join(root, platform + ' preview');
		const resources = path.join(app, platform === 'darwin-arm64' ? 'TheoremDesk.app/Contents/Resources' : 'resources');
		const out = path.join(resources, 'app/extensions/theoremdesk.theoremdesk-core/out');
		fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'tools.js'), '');
		prepareNative(resources, platform, app);
		const script = fs.readFileSync(path.join(app, 'Install-AI.sh'), 'utf8');
		assert.match(script, /ELECTRON_RUN_AS_NODE=1 "\$here\//);
		assert.match(script, /"\$source_folder"/);
		if (platform === 'darwin-arm64') { assert.match(script, /Contents\/MacOS\/TheoremDesk/); }
		assert.throws(() => prepareNative(resources, platform, path.join(root, 'other')), /ENOENT/);
		assert.throws(() => prepareNative(root, platform, app), /inside the preview/);
	}
	assert.throws(() => prepareNative(root, 'win32-x64', root), /Unsupported/);
});

test('separate-model bundling never downloads weights and keeps valid runtime metadata', (t) => {
	const root = temporary(t), td = path.join(root, 'theoremdesk'), cache = path.join(td, '.cache/tools');
	fs.mkdirSync(cache, { recursive: true }); fs.mkdirSync(path.join(td, 'tools'));
	fs.copyFileSync(path.join(__dirname, '../bundle_tools.sh'), path.join(td, 'bundle_tools.sh'));
	const seed = path.join(root, 'seed'); fs.mkdirSync(seed);
	fs.writeFileSync(path.join(seed, 'llama-server'), '#!/bin/sh\nprintf "version fixture\\n"\n');
	const archive = path.join(cache, 'llama-fixture.tar.gz');
	cp.execFileSync('tar', ['-czf', 'theoremdesk/.cache/tools/llama-fixture.tar.gz', '-C', 'seed', '.'], { cwd: root });
	const hash = crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
	const model = name => ({ file: name + '.gguf', version: name, url: 'https://invalid.example/' + name + '.gguf', sha256: 'a'.repeat(64), size: 42 });
	fs.writeFileSync(path.join(td, 'tools/tools.json'), JSON.stringify({ test: {
		llama: { version: 'fixture', url: 'https://invalid.example/llama-fixture.tar.gz', sha256: hash },
		'chat-model': model('chat'), 'embedding-model': model('embedding')
	} }));
	const resources = path.join(root, 'resources'); fs.mkdirSync(path.join(resources, 'app'), { recursive: true });
	const bash = process.platform === 'darwin' && fs.existsSync('/opt/homebrew/bin/bash') ? '/opt/homebrew/bin/bash' : 'bash';
	const env = { ...process.env, TD_BUNDLE_ONLY: 'ai', TD_MODEL_LAYOUT: 'separate' };
	const run = () => cp.spawnSync(bash, [path.join(td, 'bundle_tools.sh').replaceAll('\\', '/'), resources.replaceAll('\\', '/'), 'test'], { encoding: 'utf8', env, timeout: 30000 });
	const result = run();
	assert.equal(result.status, 0, result.stderr + result.stdout);
	assert.deepEqual(fs.readdirSync(path.join(resources, 'tools/ai/models')), []);
	const metadata = JSON.parse(fs.readFileSync(path.join(resources, 'tools/ai/models.json'), 'utf8'));
	assert.equal(metadata.chat.file, 'chat.gguf'); assert.equal(metadata.embedding.size, 42);
	fs.writeFileSync(path.join(resources, 'tools/ai/models/chat.gguf'), 'do not remove');
	assert.equal(run().status, 2);
	assert.equal(fs.readFileSync(path.join(resources, 'tools/ai/models/chat.gguf'), 'utf8'), 'do not remove');
});
