// Compare every extracted cabinet file with the exact local build input.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { excluded } = require('./prepare_msi');
function files(root, filter) {
 const result = new Map();
 function walk(directory, relative = '') {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
   if (filter && excluded(entry.name)) continue;
   const name = relative ? relative + '/' + entry.name : entry.name;
   if (entry.isDirectory()) walk(path.join(directory, entry.name), name);
   else if (entry.isFile()) result.set(name, path.join(directory, entry.name));
   else throw Error('Unexpected linked payload: ' + name);
  }
 }
 walk(root); return result;
}
function digest(file) {
 const hash = crypto.createHash('sha256'), buffer = Buffer.alloc(1024 * 1024), fd = fs.openSync(file, 'r');
 try { let length; while ((length = fs.readSync(fd, buffer, 0, buffer.length, null))) hash.update(buffer.subarray(0, length)); }
 finally { fs.closeSync(fd); }
 return hash.digest('hex');
}
function verifyMsiPayload(app, build, extracted) {
 const expected = files(app, true), actual = files(extracted, false);
 for (const name of ['prepare_model_pack.js', 'tools-manifest.json', 'install_ai_pack.js']) expected.set('resources/tools/' + name, path.join(build, 'support', name));
 expected.set('Install-AI.ps1', path.join(build, 'Install-AI.ps1'));
 expected.set('Install-AI.cmd', path.join(build, 'Install-AI.cmd'));
 if (expected.size !== actual.size) throw Error(`MSI file count differs: expected ${expected.size}, extracted ${actual.size}`);
 let bytes = 0;
 for (const [relative, source] of expected) {
  const target = actual.get(relative);
  if (!target || digest(source) !== digest(target)) throw Error('MSI payload mismatch: ' + relative);
  bytes += fs.statSync(target).size;
 }
 return { files: expected.size, bytes, mismatches: 0, aiWeightsExcluded: true };
}
module.exports = { verifyMsiPayload };
if (require.main === module) { try { console.log(JSON.stringify(verifyMsiPayload(...process.argv.slice(2)))); } catch (error) { console.error(error); process.exitCode = 1; } }
