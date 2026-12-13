// Find dynamic ELF executables/libraries without treating Lean's .o files as
// executables. linuxdeploy's directory option is deliberately non-recursive.
const fs = require('node:fs');
const path = require('node:path');
function elfPayload(root) {
 root = fs.realpathSync(root); const result = [];
 function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
   const file = path.join(directory, entry.name);
   // Optional musl prebuilds cannot run in this glibc-targeted package.
   if (/(?:^|[/.\\_-])musl(?:[/.\\_-]|$)/.test(file.slice(root.length))) continue;
   // Lean is already a self-contained official toolchain. Relocating its shared
   // libraries changes how it discovers its installation and compiler sysroot.
   // Preserve the complete toolchain and its elan proxies byte-for-byte.
   if (/[/\\]resources[/\\]tools[/\\]lean(?:[/\\]|$)/.test(file)) continue;
   if (entry.isDirectory()) { walk(file); continue; }
   if (!entry.isFile() && !entry.isSymbolicLink()) continue;
   const resolved = fs.realpathSync(file);
   if (!resolved.startsWith(root + path.sep)) throw Error('ELF scan refuses a link outside its payload: ' + file);
   if (!fs.statSync(resolved).isFile()) continue;
   const header = Buffer.alloc(20), fd = fs.openSync(resolved, 'r'); let length;
   try { length = fs.readSync(fd, header, 0, header.length, 0); } finally { fs.closeSync(fd); }
   if (length < 20 || !header.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) continue;
   // Extensions such as Jupyter ship optional prebuilds for several targets.
   // Keep those assets intact, but never feed foreign binaries to host patchelf.
   if (header[4] !== 2 || header[5] !== 1 || header.readUInt16LE(18) !== 62) continue;
   if ([2, 3].includes(header.readUInt16LE(16))) result.push(file);
  }
 }
 walk(root); return result.sort();
}
module.exports = { elfPayload };
if (require.main === module) { try { for (const file of elfPayload(process.argv[2])) process.stdout.write(file + '\0'); } catch (error) { console.error(error); process.exitCode = 1; } }
