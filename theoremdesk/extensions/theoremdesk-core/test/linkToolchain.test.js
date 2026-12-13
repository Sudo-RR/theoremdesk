const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const helper = path.resolve(__dirname, '../scripts/link_toolchain.js');

function fixture(t) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-junction-'));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const source = path.join(root, 'source with spaces'), target = path.join(root, 'target with spaces');
	fs.mkdirSync(source); fs.writeFileSync(path.join(source, 'sentinel'), 'keep');
	return { root, source, target };
}

test('junction helper handles spaces and removing the link preserves the source', (t) => {
	const { source, target } = fixture(t);
	const result = spawnSync(process.execPath, [helper, source, target], { encoding: 'utf8' });
	assert.equal(result.status, 0, result.stderr);
	assert.equal(fs.realpathSync(target), fs.realpathSync(source));
	fs.unlinkSync(target);
	assert.equal(fs.readFileSync(path.join(source, 'sentinel'), 'utf8'), 'keep');
});

test('junction helper never replaces an existing destination', (t) => {
	const { source, target } = fixture(t);
	fs.mkdirSync(target); fs.writeFileSync(path.join(target, 'original'), 'keep');
	const result = spawnSync(process.execPath, [helper, source, target], { encoding: 'utf8' });
	assert.equal(result.status, 1);
	assert.equal(fs.readFileSync(path.join(target, 'original'), 'utf8'), 'keep');
});

test('junction helper rejects incomplete and relative paths', () => {
	for (const args of [[], ['relative', 'also-relative']]) {
		const result = spawnSync(process.execPath, [helper, ...args], { encoding: 'utf8' });
		assert.equal(result.status, 2);
	}
});
