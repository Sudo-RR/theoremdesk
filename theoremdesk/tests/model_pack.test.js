const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { prepare } = require('../installer/prepare_model_pack');

function fixture(t) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-pack-'));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const source = path.join(root, 'source'), destination = path.join(root, 'pack');
	fs.mkdirSync(source); fs.mkdirSync(destination);
	const manifest = { test: Object.fromEntries(['chat-model', 'embedding-model'].map((key) => {
		const file = key + '.gguf', data = Buffer.from(key);
		fs.writeFileSync(path.join(source, file), data);
		return [key, { file, size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') }];
	})) };
	return { manifest, source, destination };
}

test('offline pack replaces same-size corruption and reuses verified files', async (t) => {
	const f = fixture(t), file = path.join(f.destination, 'chat-model.gguf');
	fs.writeFileSync(file, 'x'.repeat(f.manifest.test['chat-model'].size));
	await prepare(f.manifest, 'test', f.source, f.destination);
	assert.equal(fs.readFileSync(file, 'utf8'), 'chat-model');
	const before = fs.statSync(file).mtimeMs;
	await prepare(f.manifest, 'test', f.source, f.destination);
	assert.equal(fs.statSync(file).mtimeMs, before);
	assert.equal(fs.readFileSync(path.join(f.destination, 'SHA256SUMS'), 'utf8').split('\n').filter(Boolean).length, 2);
	assert.equal(fs.readdirSync(f.destination).some((name) => name.endsWith('.part')), false);
});

test('a corrupt source fails before changing the existing pack', async (t) => {
	const f = fixture(t);
	await prepare(f.manifest, 'test', f.source, f.destination);
	const before = fs.readFileSync(path.join(f.destination, 'SHA256SUMS'), 'utf8');
	fs.writeFileSync(path.join(f.source, 'embedding-model.gguf'), 'corrupt');
	await assert.rejects(prepare(f.manifest, 'test', f.source, f.destination), /missing or corrupt/);
	assert.equal(fs.readFileSync(path.join(f.destination, 'SHA256SUMS'), 'utf8'), before);
});

test('unsafe or incomplete model metadata cannot write outside the pack', async (t) => {
	const f = fixture(t);
	for (const file of ['../outside', '/absolute', 'C:\\outside', '..']) {
		f.manifest.test['chat-model'].file = file;
		await assert.rejects(prepare(f.manifest, 'test', f.source, f.destination), /Invalid pinned/);
	}
	await assert.rejects(prepare(f.manifest, 'missing', f.source, f.destination), /Invalid pinned/);
	assert.deepEqual(fs.readdirSync(f.destination), []);
});
