import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { dataDirectory, exe } from './tools';
import { isValidProjectName } from './generator';

interface Snapshot {
	id: string; label: string; main: string; category: string; licence: string; origin: string;
}
export interface Inspection { roots: string[]; files: number; size: number; excluded: string[]; digest: string }
export interface GalleryItem extends vscode.QuickPickItem { action?: () => Promise<void> }

export function snapshotRunner(context: vscode.ExtensionContext) {
	const home = path.join(dataDirectory(process.platform, process.env, os.homedir()), 'templates-v1');
	const python = path.join(vscode.env.appRoot, '..', 'tools', 'python', process.platform === 'win32' ? exe(process.platform,'python') : 'bin/python3');
	async function run<T>(action: string, args: object = {}): Promise<T> {
		if (!fs.existsSync(python)) throw Error('Repair the bundled Python installation for My Templates.');
		const { stdout } = await promisify(execFile)(python, ['-I', context.asAbsolutePath('scripts/snapshots.py'), home, action, JSON.stringify(args)],
			{ windowsHide: true, timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
		return JSON.parse(stdout);
	}
	return {run,home};
}

export async function personal(context: vscode.ExtensionContext): Promise<GalleryItem[]> {
	const {run,home}=snapshotRunner(context);
	async function save(folder = false) {
		const [uri] = await vscode.window.showOpenDialog({canSelectFiles: !folder, canSelectFolders: folder, canSelectMany: false,
			filters: folder ? undefined : { Archive: ['zip'] }, title: 'Choose local LaTeX source' }) ?? [];
		if (!uri || uri.scheme !== 'file') return;
		const source = uri.fsPath;
		const info = await run<Inspection>('inspect', { source });
		const main = await vscode.window.showQuickPick(info.roots, {title: 'Select the main document'});
		if (!main) return;
		const origin = await vscode.window.showQuickPick(['local', 'overleaf'], {title:'Source origin'});
		if (!origin) return;
		const label = await vscode.window.showInputBox({prompt:'Template name', value:path.parse(source).name});
		if (!label) return;
		const category = await vscode.window.showInputBox({prompt:'Category', value:'Research papers'});
		if (!category) return;
		const licence = await vscode.window.showInputBox({prompt:'Licence and attribution', value:'Unknown • personal use only'});
		if (!licence) return;
		const detail = 'Excluded: ' + (info.excluded.join(', ') || 'none');
		if (await vscode.window.showWarningMessage(`Save ${label} • ${main} • ${info.files} files, ${info.size} bytes?`, {modal:true,detail}, 'Save')) {
			await run('save', {source, main, label, category, licence, origin, digest:info.digest});
			void vscode.window.showInformationMessage('Saved in My Templates.');
		}
	}
	async function manage(s: Snapshot) {
		const id = s.id;
		const action = await vscode.window.showQuickPick(['Use','Rename','Open Source','Remove'], {title:s.label+' • '+s.licence});
		if (action === 'Open Source') {
			await vscode.commands.executeCommand('revealFileInOS',vscode.Uri.file(path.join(home,id,'source',s.main)));
		} else if (action === 'Remove') {
			if (await vscode.window.showWarningMessage('Remove only the saved snapshot of '+s.label+'?', {modal:true},'Remove')) await run('remove',{id});
		} else if (action === 'Rename') {
			const label = await vscode.window.showInputBox({prompt:'Template name',value:s.label});
			if (label) await run('rename',{id,label});
		} else if (action === 'Use') {
			const [parent] = await vscode.window.showOpenDialog({canSelectFiles:false,canSelectFolders:true,canSelectMany:false}) ?? [];
			if (!parent || parent.scheme !== 'file') return;
			const name = await vscode.window.showInputBox({prompt:'New folder',validateInput:n=>isValidProjectName(n)?undefined:'Use a simple folder name'});
			if (!name) return;
			const dest = path.join(parent.fsPath,name);
			const copy = await run<Snapshot>('use',{id,dest});
			if (await vscode.window.showWarningMessage('Created a local copy. TeX can access files and editor extensions may build on save. Review the source before trusting it.',{modal:true},'Open for Review')) {
				await context.globalState.update('theoremdesk.pendingOpen',path.join(dest,copy.main));
				await vscode.commands.executeCommand('vscode.openFolder',vscode.Uri.file(dest),true);
			}
		}
	}
	const items: GalleryItem[] = [{label:'My Templates',kind:vscode.QuickPickItemKind.Separator}];
	if (fs.existsSync(home)) {
		try {
			for (const s of await run<Snapshot[]>('list')) items.push({label:s.label, detail:[s.category,s.origin,s.main,'Compiler untested',s.licence].join(' • '),action:()=>manage(s)});
		} catch { void vscode.window.showWarningMessage('Cannot read My Templates. Check snapshot manifests and bundled Python.'); }
	}
	items.push({label:'Import Template from Folder or ZIP',action:async()=>{
		const type = await vscode.window.showQuickPick(['Folder','ZIP']);
		if(type) await save(type==='Folder');
	}}, {label:'Save Local Project as Template',action:()=>save(true)}, {label:'Browse Overleaf Gallery',action:async()=>{
		await vscode.env.openExternal(vscode.Uri.parse('https://www.overleaf.com/gallery'));
		if(await vscode.window.showInformationMessage('Create a project from a template, then download its source ZIP.', 'Import ZIP')) await save();
	}});
	return items;
}
