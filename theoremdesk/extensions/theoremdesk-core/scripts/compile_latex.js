// LaTeX Workshop adapter. All build behaviour stays in the existing compiler.
const path = require('path');
const { createAgentTools } = require('../out/agentTools');
async function main() {
	const [document, texBin] = process.argv.slice(2);
	if (!document || !texBin) { throw new Error('Expected the LaTeX document and bundled TeX bin folder.'); }
	const file = path.resolve(document);
	const abort = new AbortController();
	process.on('SIGTERM', () => abort.abort());
	process.on('SIGINT', () => abort.abort());
	const tool = createAgentTools({ root: path.dirname(file), texBin, python: '', sources: [] }).find((t) => t.name === 'compile_latex');
	const report = await tool.run({ path: path.basename(file) }, abort.signal);
	process.stdout.write(report + '\n');
	if (!/^Compiled\s/.test(report)) { process.exitCode = 1; }
}
main().catch((error) => { process.stderr.write(String(error.stack || error) + '\n'); process.exitCode = 1; });
