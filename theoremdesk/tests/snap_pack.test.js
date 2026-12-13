const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { prepareSnap } = require('../installer/prepare_snap');
test('snap recipe owns branding, stages Git and preserves normal account data and sandbox flags', t => {
 const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-snap-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
 const app = path.join(root, 'source/theoremdesk');
 for (const file of ['resources/app/product.json','resources/app/resources/linux/code.png']) {
  fs.mkdirSync(path.dirname(path.join(app, file)), { recursive: true }); fs.writeFileSync(path.join(app, file), file.endsWith('json') ? '{"applicationName":"theoremdesk"}' : 'icon');
 }
 prepareSnap(root, '1.143.17939-preview');
 const recipe = fs.readFileSync(path.join(root, 'snap/snapcraft.yaml'), 'utf8');
 assert.match(recipe, /name: theoremdesk/); assert.match(recipe, /base: core24/);
 assert.match(recipe, /confinement: classic/); assert.match(recipe, /grade: devel/);
 assert.match(recipe, /enable-patchelf/); assert.match(recipe, /- git\n/);
 assert.doesNotMatch(recipe, /vscodium|codium|https?:\/\//i);
 const launcher = fs.readFileSync(path.join(root, 'snap/local/bin/theoremdesk-launch'), 'utf8');
 assert.match(launcher, /exec "\$app\/theoremdesk" "\$@"/);
 assert.doesNotMatch(launcher, /no-sandbox|export HOME|XDG_DATA_HOME=/);
 assert.match(launcher, /install_ai_pack\.js/);
 assert.throws(() => prepareSnap(root, 'bad version'), /version/);
 const models = path.join(app, 'resources/tools/ai/models'); fs.mkdirSync(models, { recursive: true }); fs.writeFileSync(path.join(models, 'model.gguf'), 'preserve');
 assert.throws(() => prepareSnap(root, 'v1'), /separate/);
 assert.ok(fs.existsSync(path.join(models, 'model.gguf')));
});
