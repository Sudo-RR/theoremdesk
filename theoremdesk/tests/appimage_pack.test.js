const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { prepareAppImage } = require('../installer/prepare_appimage');
const { elfPayload } = require('../installer/elf_payload');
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
test('dependency scan includes nested ELF libraries and excludes relocatable compiler objects', t => {
 const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-elf-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
 const nested = path.join(root, 'resources/tools/python/lib'); fs.mkdirSync(nested, { recursive: true });
 for (const [name, type] of [['extension.so', 3], ['object.o', 1], ['tool', 2]]) {
  const bytes = Buffer.alloc(20); Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1]).copy(bytes); bytes.writeUInt16LE(type, 16); bytes.writeUInt16LE(62, 18);
  fs.writeFileSync(path.join(nested, name), bytes);
 }
 fs.writeFileSync(path.join(root, 'script'), '#!/bin/sh\n');
 const arm = Buffer.alloc(20); Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1]).copy(arm); arm.writeUInt16LE(3, 16); arm.writeUInt16LE(183, 18);
 fs.writeFileSync(path.join(nested, 'optional-arm-prebuild.node'), arm);
 const musl = Buffer.from(arm); musl.writeUInt16LE(62, 18); fs.writeFileSync(path.join(nested, 'optional.musl.node'), musl);
 const sysroot = path.join(root, 'resources/tools/lean/toolchains/pinned/lib/glibc'); fs.mkdirSync(sysroot, { recursive: true }); fs.writeFileSync(path.join(sysroot, 'libc.so'), musl);
 const leanBin = path.join(root, 'resources/tools/lean/toolchains/pinned/bin'); fs.mkdirSync(leanBin); fs.writeFileSync(path.join(leanBin, 'lean'), musl);
 assert.deepEqual(elfPayload(root).map(p => path.basename(p)), ['extension.so', 'tool']);
});
