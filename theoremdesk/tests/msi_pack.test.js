const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { prepareMsi, UPGRADE_CODE } = require('../installer/prepare_msi');
function fixture(t) {
 const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-msi-'));
 t.after(() => fs.rmSync(root, { recursive: true, force: true }));
 const app = path.join(root, 'app & spaces');
 for (const file of ['TheoremDesk.exe', 'resources/tools/bundled.json', 'resources/app/extensions/theoremdesk.theoremdesk-core/out/tools.js', 'resources/tools/lean/Init.olean', 'resources/tools/python/a.py', 'resources/tools/python/__pycache__/a.pyc', 'resources/tools/ai/models/chat.gguf', 'resources/app/app.js.map']) {
  const target = path.join(app, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, file);
 }
 return { root, app, output: path.join(root, 'output') };
}
test('MSI owns its identifiers, preserves tool sources and excludes weights and runtime caches', t => {
 const { app, output } = fixture(t); const receipt = prepareMsi(app, output);
 const source = fs.readFileSync(path.join(output, 'TheoremDesk.wxs'), 'utf8');
 assert.equal(receipt.fileCount, 9);
 assert.match(source, /app &amp; spaces/);
 assert.match(source, /Init\.olean/); assert.match(source, /a\.py"/);
 assert.doesNotMatch(source, /\.gguf|__pycache__|app\.js\.map|VSCodium|Copilot|965370CD/);
 assert.ok(source.includes(UPGRADE_CODE)); assert.match(source, /EmbedCab="no"/);
 assert.match(source, /RemoveFolderEx On="uninstall" Property="TD_INSTALL_PATH"/);
 assert.match(source, /Software\\TheoremDesk\\MSI/);
 assert.match(fs.readFileSync(path.join(output, 'support/install_ai_pack.js'), 'utf8'), /dataDirectory/);
 assert.match(fs.readFileSync(path.join(output, 'Install-AI.ps1'), 'utf8'), /finally.*ELECTRON_RUN_AS_NODE/);
 const again = prepareMsi(app, output); assert.deepEqual(again, receipt);
 assert.equal(fs.readFileSync(path.join(output, 'TheoremDesk.wxs'), 'utf8'), source);
 assert.ok(fs.existsSync(path.join(app, 'resources/tools/ai/models/chat.gguf')));
});
test('MSI rejects incompatible versions and output inside its input payload', t => {
 const { app, output } = fixture(t);
 for (const v of ['1.2.3-preview', '256.1.1', '1.256.1', '1.1.65536']) assert.throws(() => prepareMsi(app, output, v), /version/i);
 assert.throws(() => prepareMsi(app, path.join(app, 'generated')), /outside/);
});
