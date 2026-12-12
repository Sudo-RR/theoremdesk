// Real LaTeX Workshop recipe with the packaged Electron executable as Node.
const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const { execFile } = require('child_process');
const { promisify } = require('util');
async function waitFor(predicate, label) {
	const deadline = Date.now() + 40_000;
	while (Date.now() < deadline) { if (predicate()) { return; } await new Promise((r) => setTimeout(r, 250)); }
	throw new Error(`Timed out waiting for ${label}`);
}
exports.run = async function (ext, step) {
	const config = () => vscode.workspace.getConfiguration('latex-workshop');
	await waitFor(() => config().get('latex.recipe.default') === 'first' && config().get('latex.recipes')?.[0]?.name === 'TheoremDesk (bundled)', 'the bundled recipe');
	const tool = config().get('latex.tools').find((t) => t.name === 'theoremdesk');
	step('a fresh profile receives the existing TheoremDesk compiler recipe', tool.command === process.execPath && tool.env.ELECTRON_RUN_AS_NODE === '1' && fs.existsSync(tool.args[0]), tool);
	const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
	const dir = path.join(root, 'manuscript'); fs.mkdirSync(dir, { recursive: true });
	async function build(name, source) {
		const file = path.join(dir, name + '.tex'); fs.writeFileSync(file, source);
		const document = await vscode.workspace.openTextDocument(file); await vscode.window.showTextDocument(document);
		await vscode.commands.executeCommand('latex-workshop.build');
		await waitFor(() => {
			if (!fs.existsSync(path.join(dir, name + '.pdf')) || !fs.existsSync(path.join(dir, name + '.log'))) { return false; }
			const log = fs.readFileSync(path.join(dir, name + '.log'), 'latin1');
			return /Output written on/.test(log) && !/undefined|Label\(s\) may have changed/.test(log);
		}, `${name} PDF with resolved references`);
	}
	await build('plain', '\\documentclass{article}\n\\begin{document}\n\\section{Result}\\label{sec:result}\nSee Section~\\ref{sec:result}.\n\\end{document}\n');
	step('LaTeX Workshop builds without a bibliography or latexmk and resolves references', fs.statSync(path.join(dir, 'plain.pdf')).size > 0, 'Bundled compiler, two pdflatex passes');
	fs.writeFileSync(path.join(dir, 'refs.bib'), '@article{fixture, author={A. Author}, title={A test reference}, journal={Test Journal}, year={2026}}\n');
	await build('cited', '\\documentclass{article}\n\\begin{document}\nA citation~\\cite{fixture}.\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n');
	step('LaTeX Workshop uses the same compiler for BibTeX and resolved citations', fs.readFileSync(path.join(dir, 'cited.bbl'), 'utf8').includes('fixture'), 'Bundled pdflatex/BibTeX; citation resolved');
	const bad = path.join(dir, 'broken.tex'); fs.writeFileSync(bad, '\\documentclass{article}\n\\begin{document}\n\\unknowncommand\n\\end{document}\n');
	let failure;
	try { await promisify(execFile)(tool.command, [tool.args[0], bad, tool.args[2]], { env: { ...process.env, ...tool.env }, windowsHide: true, timeout: 40_000 }); }
	catch (error) { failure = error; }
	step('the compiler adapter exits unsuccessfully for invalid LaTeX', failure?.code === 1 && /Did not compile/.test(failure.stdout), String(failure?.stdout ?? 'unexpected success'));
	await config().update('latex.recipes', [{ name: 'Workspace-only', tools: ['pdflatex', 'pdflatex'] }], vscode.ConfigurationTarget.Workspace);
	await build('workspace', '\\documentclass{article}\n\\begin{document}\n\\section{Project recipe}\\label{sec:project}\nSee Section~\\ref{sec:project}.\n\\end{document}\n');
	step('a project-defined recipe list takes precedence over the app default', config().get('latex.recipes')[0].name === 'Workspace-only' && fs.statSync(path.join(dir, 'workspace.pdf')).size > 0, 'The standard first-recipe selector respects workspace settings');
};
