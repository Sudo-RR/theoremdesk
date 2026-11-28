// Draft the Paper, in the app. Phase 1: gather the project's materials
// (the author checks them), then write the outline (the author reviews
// it). Everything is saved in .theoremdesk/draft/, so each stage can be
// redone or edited before the next. The stages' logic is in draft/.
//
// The model: the one chosen for drafting (theoremdesk.draft.model), which
// can be the agent's model (TheoremDesk Local or an API), a Claude plan
// through Claude Code, or a ChatGPT plan through Codex. Drafting works with
// the local model, but a large model writes far better papers, so with the
// local model TheoremDesk recommends connecting Claude or ChatGPT first.

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { CliAgent, CliJsonModel, findCli } from './cliModels';
import { gatherMaterials, Materials, materialsMarkdown } from './draft/materials';
import { generateOutline, outlineMarkdown } from './draft/outline';
import { Providers } from './providers';
import { JsonModel } from './wizard';

type DraftModel = 'agent' | 'claude-code' | 'codex';

const NOTES_TEMPLATE = `# Notes for the draft

Anything the paper should say that the project's files don't: the main
idea in your words, results not in a notebook or Lean file, what to stress,
what to leave out. Then run **Draft the Paper** again to gather it.
`;

function root(): string | undefined {
	return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function draftDir(r: string): string {
	return path.join(r, '.theoremdesk', 'draft');
}

function config() {
	return vscode.workspace.getConfiguration('theoremdesk.draft');
}

export class DraftCommands {
	constructor(private readonly providers: Providers) {}

	/** The drafting model, after recommending Claude or ChatGPT over the local model. */
	private async model(): Promise<JsonModel | undefined> {
		let choice = config().get<DraftModel>('model', 'agent');
		if (choice === 'agent' && this.providers.current() === 'local') {
			const claude = 'Use My Claude Plan';
			const chatgpt = 'Use My ChatGPT Plan';
			const api = 'Use an API Key...';
			const local = 'Continue with the Local Model';
			const pick = await vscode.window.showWarningMessage(
				'Drafting a paper works far better with Claude or ChatGPT.',
				{
					modal: true,
					detail:
						'TheoremDesk Local (Qwen3.5-9B) can draft, but on a laptop it takes hours and writes noticeably weaker prose and arguments. Claude or ChatGPT, through your plan (Claude Code or Codex) or an API key, gives a much better first draft. You can change this later with the theoremdesk.draft.model setting.',
				},
				claude,
				chatgpt,
				api,
				local,
			);
			if (!pick) {
				return undefined;
			}
			if (pick === api) {
				await this.providers.choose();
				if (this.providers.current() === 'local') {
					return undefined;
				}
			} else if (pick !== local) {
				choice = pick === claude ? 'claude-code' : 'codex';
				await config().update('model', choice, vscode.ConfigurationTarget.Global);
			}
		}
		if (choice === 'claude-code' || choice === 'codex') {
			const agent: CliAgent = choice === 'claude-code' ? 'claude' : 'codex';
			const exe = await findCli(agent);
			if (!exe) {
				const name = agent === 'claude' ? 'Claude Code' : 'Codex';
				const open = 'Open Install Instructions';
				if ((await vscode.window.showWarningMessage(`${name} isn't installed. Install it, sign in once with your plan, then draft again.`, open)) === open) {
					await vscode.env.openExternal(vscode.Uri.parse(agent === 'claude' ? 'https://code.claude.com/docs/en/setup' : 'https://learn.chatgpt.com/docs/codex/cli'));
				}
				return undefined;
			}
			return new CliJsonModel(agent, exe, { model: config().get<string>('cliModel') || undefined });
		}
		return (await this.providers.model()) as unknown as JsonModel;
	}

	/** Stage 0: gather the materials and show them. */
	async start(): Promise<void> {
		const r = root();
		if (!r) {
			void vscode.window.showWarningMessage('Open your project folder first.');
			return;
		}
		const dir = draftDir(r);
		fs.mkdirSync(dir, { recursive: true });
		const notes = path.join(dir, 'notes.md');
		if (!fs.existsSync(notes)) {
			fs.writeFileSync(notes, NOTES_TEMPLATE);
		}
		const materials = gatherMaterials(r);
		if (!materials.manuscript) {
			void vscode.window.showWarningMessage('This project has no LaTeX manuscript (a .tex file with \\documentclass). Create one with the New Project Wizard or New LaTeX Document first.');
			return;
		}
		fs.writeFileSync(path.join(dir, 'materials.json'), JSON.stringify(materials, null, 1));
		fs.writeFileSync(path.join(dir, 'materials.md'), materialsMarkdown(materials));
		await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(path.join(dir, 'materials.md')));
		const outline = 'Write the Outline';
		const edit = 'Add Notes';
		const counts = (k: string) => materials.items.filter((i) => i.kind === k).length;
		const choice = await vscode.window.showInformationMessage(
			`Gathered ${counts('theorem')} Lean results, ${counts('result')} computed results and ${counts('paper')} papers${counts('brief') ? ' and the brief' : ''}. Check them, then write the outline.`,
			outline,
			edit,
		);
		if (choice === outline) {
			await this.outline();
		} else if (choice === edit) {
			await vscode.window.showTextDocument(vscode.Uri.file(notes));
		}
	}

	/** Stage 1: the outline, for the author to review. */
	async outline(): Promise<void> {
		const r = root();
		if (!r) {
			return;
		}
		const dir = draftDir(r);
		let materials: Materials;
		try {
			materials = JSON.parse(fs.readFileSync(path.join(dir, 'materials.json'), 'utf8')) as Materials;
		} catch {
			await this.start();
			return;
		}
		const model = await this.model();
		if (!model) {
			return;
		}
		try {
			const check = await vscode.window.withProgress(
				{ location: vscode.ProgressLocation.Notification, title: `Writing the outline with ${model.model}`, cancellable: true },
				(progress, token) => {
					const abort = new AbortController();
					token.onCancellationRequested(() => abort.abort());
					progress.report({ message: 'reading the materials (a few minutes)' });
					return generateOutline(model, materials, { mode: config().get<'math-physics' | 'ml'>('mode', 'math-physics'), signal: abort.signal });
				},
			);
			fs.writeFileSync(path.join(dir, 'outline.json'), JSON.stringify(check.outline, null, 1));
			fs.writeFileSync(path.join(dir, 'outline.md'), outlineMarkdown(check));
			fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ version: 1, stage: 'outline', model: model.model, updated: new Date().toISOString(), corrections: check.corrections }, null, 1));
			await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(path.join(dir, 'outline.md')));
			const editJson = 'Edit the Outline';
			const choice = await vscode.window.showInformationMessage(
				`The outline is ready${check.corrections.length ? `; TheoremDesk's checks corrected ${check.corrections.length} thing${check.corrections.length === 1 ? '' : 's'} (listed at the end)` : ''}. Review it: the literature search and writing come next.`,
				editJson,
			);
			if (choice === editJson) {
				await vscode.window.showTextDocument(vscode.Uri.file(path.join(dir, 'outline.json')));
			}
		} catch (error) {
			if (!/abort/i.test(String(error))) {
				void vscode.window.showErrorMessage(`Couldn't write the outline: ${(error as Error).message}`);
			}
		}
	}
}
