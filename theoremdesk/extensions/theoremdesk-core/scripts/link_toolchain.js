// Run with the bundled Electron runtime in Node mode, outside its extension host.
// No shell interpolation or additional runtime installation is needed.
const fs = require('node:fs');
const path = require('node:path');
const [source, target, extra] = process.argv.slice(2);
if (!source || !target || extra || !path.isAbsolute(source) || !path.isAbsolute(target)) {
	console.error('usage: link_toolchain.js <absolute source directory> <absolute new junction>');
	process.exitCode = 2;
} else {
	try {
		if (!fs.statSync(source).isDirectory()) { throw new Error('The toolchain source must be a directory.'); }
		fs.symlinkSync(source, target, 'junction');
	} catch (error) { console.error(error.message); process.exitCode = 1; }
}
