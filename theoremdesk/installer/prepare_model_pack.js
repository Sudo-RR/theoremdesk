// Build the offline model pack from pinned local files, without downloading.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');

async function digest(file) {
	const hash = crypto.createHash('sha256');
	await pipeline(fs.createReadStream(file), hash);
	return hash.digest('hex');
}

async function matches(file, model) {
	try { return (await fs.promises.stat(file)).size === model.size && await digest(file) === model.sha256; }
	catch (error) { if (error.code === 'ENOENT') { return false; } throw error; }
}

async function prepare(manifest, platform, source, destination) {
	const models = ['chat-model', 'embedding-model'].map((key) => {
		const model = manifest[platform]?.[key];
		if (!model || !/^[\w.-]+$/.test(model.file) || model.file === '.' || model.file === '..'
			|| !/^[a-f0-9]{64}$/.test(model.sha256) || !Number.isSafeInteger(model.size) || model.size <= 0) {
			throw new Error(`Invalid pinned ${key} for ${platform}`);
		}
		return model;
	});
	if (new Set(models.map((m) => m.file)).size !== models.length) { throw new Error('Duplicate model filenames'); }
	// Verify every source before modifying a previously usable pack.
	for (const model of models) {
		if (!await matches(path.join(source, model.file), model)) { throw new Error(`Pinned model missing or corrupt: ${model.file}`); }
	}
	await fs.promises.mkdir(destination, { recursive: true });
	for (const model of models) {
		const target = path.join(destination, model.file);
		if (await matches(target, model)) { continue; }
		const temporary = target + '.' + crypto.randomUUID() + '.part';
		try {
			await fs.promises.copyFile(path.join(source, model.file), temporary, fs.constants.COPYFILE_EXCL);
			if (!await matches(temporary, model)) { throw new Error(`Model changed while copying: ${model.file}`); }
			await fs.promises.rename(temporary, target);
		} finally { await fs.promises.rm(temporary, { force: true }); }
	}
	await fs.promises.writeFile(path.join(destination, 'SHA256SUMS'), models.map((m) => `${m.sha256}  ${m.file}\n`).join(''));
}

module.exports = { prepare };
if (require.main === module) {
	const [manifest, platform, source, destination] = process.argv.slice(2);
	if (!destination) { console.error('usage: prepare_model_pack.js <tools.json> <platform> <source> <destination>'); process.exitCode = 2; }
	else { prepare(JSON.parse(fs.readFileSync(manifest, 'utf8')), platform, source, destination).catch((error) => { console.error(error.message); process.exitCode = 1; }); }
}
