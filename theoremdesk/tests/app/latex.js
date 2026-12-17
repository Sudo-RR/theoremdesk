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
	const commands = await vscode.commands.getCommands(true);
	step('Template, compiler, local library and optional Overleaf commands work without installing Overleaf Workshop',
		['newLatexDocument','tex','library.addIdentifier','library.rebuild','overleaf'].every(id=>commands.includes('theoremdesk.'+id)) &&
		!vscode.extensions.getExtension('overleaf-workshop.overleaf-workshop'), 'Isolated extensions directory');
	const python = path.join(vscode.env.appRoot,'..','tools','python',process.platform==='win32'?'python.exe':'bin/python3');
	const storage = fs.realpathSync(root);
	const snapshot = async (op,args={}) => JSON.parse((await promisify(execFile)(python,
		['-I',path.join(ext.extensionPath,'scripts','snapshots.py'),path.join(storage,'templates'),op,JSON.stringify(args)],
		{windowsHide:true,timeout:30000})).stdout);
	const source = path.join(storage,'original');
	fs.mkdirSync(path.join(source,'src'),{recursive:true});
	const main = 'src/author.tex';
	const original = '\\documentclass{article}\n\\begin{document}\nResult.\\bibliographystyle{plain}\\bibliography{refs}\n\\end{document}\n';
	fs.writeFileSync(path.join(source,main),original);
	fs.writeFileSync(path.join(source,'src/refs.bib'),'');
	const {digest} = await snapshot('inspect',{source});
	const archive = path.join(storage,'example.zip');
	await snapshot('zip',{source,digest,dest:archive});
	const {id} = await snapshot('save',{source:archive,main,label:'Paper',category:'Article',origin:'local',licence:'Personal',digest});
	const dest = path.join(storage,'New paper');
	await snapshot('use',{id,dest});
	await snapshot('remove',{id});
	const texFile = path.join(dest,main);
	step('Packaged Python round-trips personal source ZIP with a nested root',fs.readFileSync(texFile,'utf8')===original,main);
	const {proposal}=require(path.join(ext.extensionPath,'out/evidence'));
	const {reviewProposal,proposalOpen}=require(path.join(ext.extensionPath,'out/editReview'));
	const tex=await vscode.workspace.openTextDocument(texFile);
	const bib=await vscode.workspace.openTextDocument(path.join(dest,'src/refs.bib'));
	const edit=proposal({title:'Synthetic record',authors:['A. Author'],year:2026,doi:'10.0000/synthetic'},'',original,original.indexOf('Result.')+6);
	let reviewed=0;
	for(const [document,next] of [[bib,edit.bib],[tex,edit.tex]]) {
		await reviewProposal(document.fileName,next,'Test citation',async()=>{
			await waitFor(proposalOpen,'citation diff');
			reviewed++;
			return 'Approve';
		});
	}
	const changes=new vscode.WorkspaceEdit();
	for(const [document,next] of [[bib,edit.bib],[tex,edit.tex]]) changes.replace(document.uri,new vscode.Range(document.positionAt(0),document.positionAt(document.getText().length)),next);
	const applied=await vscode.workspace.applyEdit(changes);
	const updatedTex=await vscode.workspace.openTextDocument(tex.uri);
	const updatedBib=await vscode.workspace.openTextDocument(bib.uri);
	const normalize=s=>s.replace(/\r\n/g,'\n');
	step('Citation proposal opens both editor diffs before applying',reviewed===2 && applied && normalize(updatedTex.getText())===edit.tex && normalize(updatedBib.getText())===edit.bib,
		JSON.stringify({reviewed,applied,texClosed:tex.isClosed,bibClosed:bib.isClosed,texMatch:updatedTex.getText()===edit.tex,bibMatch:updatedBib.getText()===edit.bib}));
	await vscode.window.showTextDocument(updatedTex);
	await vscode.commands.executeCommand('undo');
	step('Editor undo restores citation text and leaves snapshot source intact',normalize(updatedTex.getText())===original && fs.readFileSync(path.join(source,main),'utf8')===original,main);
	await config().update('latex.recipes', [{ name: 'Workspace-only', tools: ['pdflatex', 'pdflatex'] }], vscode.ConfigurationTarget.Workspace);
	await build('workspace', '\\documentclass{article}\n\\begin{document}\n\\section{Project recipe}\\label{sec:project}\nSee Section~\\ref{sec:project}.\n\\end{document}\n');
	step('a project-defined recipe list takes precedence over the app default', config().get('latex.recipes')[0].name === 'Workspace-only' && fs.statSync(path.join(dir, 'workspace.pdf')).size > 0, 'The standard first-recipe selector respects workspace settings');
};
