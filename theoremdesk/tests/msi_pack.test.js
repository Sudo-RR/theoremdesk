const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { prepareMsi, UPGRADE_CODE } = require('../installer/prepare_msi');
const { verifyMsiPayload } = require('../installer/verify_msi_payload');
function fixture(t) {
 const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-msi-'));
 t.after(() => fs.rmSync(root, { recursive: true, force: true }));
 const app = path.join(root, 'app & spaces');
 for (const file of ['TheoremDesk.exe', 'resources/tools/bundled.json', 'resources/app/extensions/theoremdesk.theoremdesk-core/out/tools.js', 'resources/tools/lean/Init.olean', 'resources/tools/python/a.py', 'resources/fonts/private.ttf', 'resources/tools/python/__pycache__/a.pyc', 'resources/tools/ai/models/chat.gguf', 'resources/app/app.js.map']) {
  const target = path.join(app, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, file);
 }
 return { root, app, output: path.join(root, 'output') };
}
test('MSI owns its identifiers, preserves tool sources and excludes weights and runtime caches', t => {
 const { app, output } = fixture(t); const receipt = prepareMsi(app, output);
 const source = fs.readFileSync(path.join(output, 'TheoremDesk.wxs'), 'utf8');
 assert.equal(receipt.fileCount, 11);
 assert.match(source, /app &amp; spaces/);
 assert.match(source, /Init\.olean/); assert.match(source, /a\.py"/);
 assert.doesNotMatch(source, /\.gguf|__pycache__|app\.js\.map|VSCodium|Copilot|965370CD/);
 assert.ok(source.includes(UPGRADE_CODE)); assert.match(source, /EmbedCab="no"/);
 assert.match(source, /Name="private.ttf"[^>]*DefaultLanguage="0"/);
 assert.doesNotMatch(source, /<Font\b/);
 assert.match(source, /RemoveFolderEx On="uninstall" Property="TD_INSTALL_PATH"/);
 assert.match(source, /Software\\TheoremDesk\\MSI/);
 assert.match(fs.readFileSync(path.join(output, 'support/install_ai_pack.js'), 'utf8'), /dataDirectory/);
 const importer = fs.readFileSync(path.join(output, 'Install-AI.ps1'), 'utf8');
 assert.match(importer, /EnvironmentVariables\['ELECTRON_RUN_AS_NODE'\] = '1'/);
 assert.match(importer, /WaitForExit\(\)/);
 assert.match(importer, /process.ExitCode -ne 0/);
 assert.doesNotMatch(importer, /LASTEXITCODE|\$env:ELECTRON_RUN_AS_NODE =/);
 const batch = fs.readFileSync(path.join(output, 'Install-AI.cmd'), 'utf8');
 assert.match(batch, /setlocal DisableDelayedExpansion/);
 assert.match(batch, /exit \/b %ERRORLEVEL%/);
 assert.doesNotMatch(batch, /powershell|ExecutionPolicy/i);
 const again = prepareMsi(app, output); assert.deepEqual(again, receipt);
 assert.equal(fs.readFileSync(path.join(output, 'TheoremDesk.wxs'), 'utf8'), source);
 assert.ok(fs.existsSync(path.join(app, 'resources/tools/ai/models/chat.gguf')));
});
test('MSI rejects incompatible versions and output inside its input payload', t => {
 const { app, output } = fixture(t);
 for (const v of ['1.2.3-preview', '256.1.1', '1.256.1', '1.1.65536']) assert.throws(() => prepareMsi(app, output, v), /version/i);
 assert.throws(() => prepareMsi(app, path.join(app, 'generated')), /outside/);
});
test('extracted MSI verification rejects altered libraries and unexpected files', t => {
 const { root, app, output } = fixture(t); prepareMsi(app, output);
 const extracted = path.join(root, 'extracted'); fs.cpSync(app, extracted, { recursive: true });
 for (const name of ['resources/tools/python/__pycache__', 'resources/tools/ai/models', 'resources/app/app.js.map']) fs.rmSync(path.join(extracted, name), { recursive: true });
 for (const name of ['prepare_model_pack.js','tools-manifest.json','install_ai_pack.js']) fs.copyFileSync(path.join(output, 'support', name), path.join(extracted, 'resources/tools', name));
 fs.copyFileSync(path.join(output, 'Install-AI.ps1'), path.join(extracted, 'Install-AI.ps1'));
 fs.copyFileSync(path.join(output, 'Install-AI.cmd'), path.join(extracted, 'Install-AI.cmd'));
 assert.equal(verifyMsiPayload(app, output, extracted).files, 11);
 fs.writeFileSync(path.join(extracted, 'resources/tools/lean/Init.olean'), 'altered library');
 assert.throws(() => verifyMsiPayload(app, output, extracted), /mismatch/);
 fs.writeFileSync(path.join(extracted, 'unexpected.txt'), 'extra');
 assert.throws(() => verifyMsiPayload(app, output, extracted), /count differs/);
});
