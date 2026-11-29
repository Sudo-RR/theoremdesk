// Reviewing and applying a proposed file change, shared by the Agent and
// Draft the Paper: the change opens as a side-by-side diff (the file on the
// left, the proposal on the right) to apply or not; an applied change goes
// through the editor and is saved, so Ctrl+Z undoes it.

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

export const PROPOSED_SCHEME = 'theoremdesk-proposed';

const proposed = new Map<string, string>();

/** Serve proposed contents to diff editors. Register once, at activation. */
export function registerProposedContent(): vscode.Disposable {
	return vscode.workspace.registerTextDocumentContentProvider(PROPOSED_SCHEME, { provideTextDocumentContent: (uri) => proposed.get(uri.toString()) ?? '' });
}

/** A file as the user sees it: an open editor's text, unsaved changes included. */
export function readText(file: string): string {
	const open = vscode.workspace.textDocuments.find((d) => d.uri.scheme === 'file' && path.resolve(d.uri.fsPath) === path.resolve(file));
	return open ? open.getText() : fs.readFileSync(file, 'utf8');
}

/** Whether a proposal's diff is open now (for the in-app test). */
export function proposalOpen(): boolean {
	return vscode.window.tabGroups.all.some((g) => g.tabs.some((t) => t.input instanceof vscode.TabInputTextDiff && t.input.modified.scheme === PROPOSED_SCHEME));
}

/**
 * Show `after` as a proposed new content for `file`, ask with `confirm`
 * (which shows the choices and returns the one picked), close the diff,
 * and return the choice.
 */
export async function reviewProposal(
	file: string,
	after: string,
	title: string,
	confirm: () => Promise<string | undefined>,
): Promise<string | undefined> {
	const rel = vscode.workspace.asRelativePath(file);
	const exists = fs.existsSync(file);
	const right = vscode.Uri.from({ scheme: PROPOSED_SCHEME, path: `/${rel}`, query: String(Date.now()) });
	proposed.set(right.toString(), after);
	const left = exists ? vscode.Uri.file(file) : vscode.Uri.from({ scheme: PROPOSED_SCHEME, path: `/${rel}`, query: 'new' });
	if (!exists) {
		proposed.set(left.toString(), '');
	}
	try {
		await vscode.commands.executeCommand('vscode.diff', left, right, `${rel}: ${title}${exists ? '' : ' (new file)'}`, { preview: true });
		return await confirm();
	} finally {
		for (const group of vscode.window.tabGroups.all) {
			for (const tab of group.tabs) {
				if (tab.input instanceof vscode.TabInputTextDiff && tab.input.modified.toString() === right.toString()) {
					await vscode.window.tabGroups.close(tab);
				}
			}
		}
		proposed.delete(right.toString());
		proposed.delete(left.toString());
	}
}

/** Apply a change through the editor, save it, and show the file, so Ctrl+Z undoes it. */
export async function applyEdit(file: string, text: string): Promise<void> {
	const uri = vscode.Uri.file(file);
	const edit = new vscode.WorkspaceEdit();
	if (fs.existsSync(file)) {
		const doc = await vscode.workspace.openTextDocument(uri);
		edit.replace(uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), text);
	} else {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		edit.createFile(uri, { ignoreIfExists: true });
		edit.insert(uri, new vscode.Position(0, 0), text);
	}
	if (!(await vscode.workspace.applyEdit(edit))) {
		throw new Error(`the editor refused the change to ${vscode.workspace.asRelativePath(uri)}`);
	}
	const doc = await vscode.workspace.openTextDocument(uri);
	await doc.save();
	await vscode.window.showTextDocument(doc, { preview: true, preserveFocus: true });
}
