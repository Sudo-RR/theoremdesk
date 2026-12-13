const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { prepareAppImage } = require('../installer/prepare_appimage');
test('AppImage launcher preserves resources, quoted arguments and separate model import', t => {
 const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-appimage-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
 for (const file of ['theoremdesk','resources/app/product.json','resources/app/resources/linux/code.png']) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), file.endsWith('json') ? '{"applicationName":"theoremdesk"}' : 'fixture');
 }
 prepareAppImage(root, '1.143.17939-preview');
 const launch = fs.readFileSync(path.join(root, 'AppRun'), 'utf8');
 assert.match(launch, /exec "\$here\/theoremdesk" "\$@"/);
 assert.match(launch, /LD_LIBRARY_PATH="\$here\/usr\/lib/);
 assert.match(launch, /--theoremdesk-install-ai/);
 assert.doesNotMatch(launch, /no-sandbox|vscodium|update/i);
 assert.match(fs.readFileSync(path.join(root, 'theoremdesk.desktop'), 'utf8'), /Exec=AppRun %F/);
 const models = path.join(root, 'resources/tools/ai/models'); fs.mkdirSync(models, { recursive: true }); fs.writeFileSync(path.join(models, 'model.gguf'), 'preserve');
 assert.throws(() => prepareAppImage(root, 'v1'), /separate/);
 assert.equal(fs.readFileSync(path.join(models, 'model.gguf'), 'utf8'), 'preserve');
});
