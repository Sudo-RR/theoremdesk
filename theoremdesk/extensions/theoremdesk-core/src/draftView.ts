// Native Draft panel: no webview, network, fonts or additional toolchain.
import * as vscode from 'vscode';
import { DraftArtifact, DraftStage, DraftStageStatus, draftStatus } from './draft/status';
import { readText } from './editReview';

type Node = DraftStageStatus | DraftArtifact;
export class DraftView implements vscode.TreeDataProvider<Node>, vscode.Disposable {
	private readonly changed = new vscode.EventEmitter<Node | undefined>();
	readonly onDidChangeTreeData = this.changed.event;
	private active?: { stage: DraftStage; message: string };
	private busy = false;
	private readonly watcher = vscode.workspace.createFileSystemWatcher('**/.theoremdesk/draft/**');
	private readonly subscriptions: vscode.Disposable[];
	constructor() {
		this.subscriptions = [this.watcher, this.watcher.onDidCreate(() => this.refresh()), this.watcher.onDidChange(() => this.refresh()), this.watcher.onDidDelete(() => this.refresh()), vscode.workspace.onDidChangeWorkspaceFolders(() => this.refresh()), vscode.workspace.onDidChangeTextDocument((e) => { if (/\.theoremdesk[\\/]draft|\.tex$/.test(e.document.uri.fsPath)) { this.refresh(); } })];
	}
	dispose(): void { this.subscriptions.forEach((s) => s.dispose()); this.changed.dispose(); }
	refresh(): void { this.changed.fire(undefined); }
	progress(stage: DraftStage | undefined, message = ''): void { this.active = stage ? { stage, message } : undefined; this.refresh(); }
	async run(task: () => Promise<void>): Promise<void> {
		if (this.busy) { void vscode.window.showInformationMessage('A drafting stage is already running. Finish or cancel it before starting another.'); return; }
		this.busy = true;
		try { await task(); } finally { this.busy = false; this.progress(undefined); }
	}
	getChildren(element?: Node): Node[] {
		if (element) { return 'artifacts' in element ? element.artifacts : []; }
		const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
		if (!root) { return []; }
		return draftStatus(root, (file) => { try { return readText(file); } catch { return undefined; } });
	}
	getTreeItem(node: Node): vscode.TreeItem {
		if (!('artifacts' in node)) {
			const item = new vscode.TreeItem(node.label);
			item.resourceUri = vscode.Uri.file(node.file);
			item.command = { command: 'vscode.open', title: node.label, arguments: [item.resourceUri] };
			return item;
		}
		const running = this.active?.stage === node.id;
		const item = new vscode.TreeItem(node.label, node.artifacts.length ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
		item.id = node.id;
		item.description = running ? this.active!.message || 'Working…' : node.detail;
		const icon = running ? 'sync~spin' : ({ ready: 'circle-outline', waiting: 'circle-slash', saved: 'check', partial: 'debug-pause', invalid: 'warning' } as const)[node.status];
		item.iconPath = new vscode.ThemeIcon(icon, node.status === 'invalid' ? new vscode.ThemeColor('problemsWarningIcon.foreground') : undefined);
		item.tooltip = `${node.label}\n${node.reason ?? node.detail}${node.status === 'waiting' ? '' : '\nRun or resume this stage. Expand to open saved files.'}`;
		item.accessibilityInformation = { label: `${node.label}, ${running ? this.active!.message : node.detail}` };
		if (node.status !== 'waiting' && !this.busy) { item.command = { command: node.command, title: node.label }; }
		return item;
	}
}
