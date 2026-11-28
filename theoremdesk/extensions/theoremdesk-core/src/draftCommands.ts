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
import { applyLiterature, findLiterature, LiteraturePaper, LiteratureResult, literatureMarkdown } from './draft/literature';
import { generateOutline, Outline, outlineMarkdown } from './draft/outline';
import { Paper, SourceId } from './literature';
import { embeddingQuery } from './llm';
import { LocalAiService } from './localAiService';
import { createSources } from './sources';
import { Providers } from './providers';
import { FIELDS, JsonModel } from './wizard';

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
	constructor(
		private readonly providers: Providers,
		private readonly ai: LocalAiService,
		private readonly addToLibrary?: (paper: Paper) => Promise<void>,
	) {}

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
			const next = 'Find the Literature';
			const choice = await vscode.window.showInformationMessage(
				`The outline is ready${check.corrections.length ? `; TheoremDesk's checks corrected ${check.corrections.length} thing${check.corrections.length === 1 ? '' : 's'} (listed at the end)` : ''}. Review it, then find the literature.`,
				next,
				editJson,
			);
			if (choice === editJson) {
				await vscode.window.showTextDocument(vscode.Uri.file(path.join(dir, 'outline.json')));
			} else if (choice === next) {
				await this.literature();
			}
		} catch (error) {
			if (!/abort/i.test(String(error))) {
				void vscode.window.showErrorMessage(`Couldn't write the outline: ${(error as Error).message}`);
			}
		}
	}

	/** Stage 2: the literature, reviewed by the author, then into the bibliography. */
	async literature(): Promise<void> {
		const r = root();
		if (!r) {
			return;
		}
		const dir = draftDir(r);
		let materials: Materials;
		let outline: Outline;
		try {
			materials = JSON.parse(fs.readFileSync(path.join(dir, 'materials.json'), 'utf8')) as Materials;
			outline = JSON.parse(fs.readFileSync(path.join(dir, 'outline.json'), 'utf8')) as Outline;
		} catch {
			void vscode.window.showWarningMessage('Write the outline first: the literature search follows its plan.');
			return;
		}
		const model = await this.model();
		if (!model) {
			return;
		}
		const manuscript = path.join(r, materials.manuscript?.file ?? 'manuscript/main.tex');
		const bibFile = this.bibFile(manuscript);
		const bib = fs.existsSync(bibFile) ? fs.readFileSync(bibFile, 'utf8') : '';
		let result: LiteratureResult;
		try {
			result = await vscode.window.withProgress(
				{ location: vscode.ProgressLocation.Notification, title: 'Finding the literature', cancellable: true },
				async (progress, token) => {
					const abort = new AbortController();
					token.onCancellationRequested(() => abort.abort());
					const embedder = this.ai.available ? await this.ai.client('embedding').catch(() => undefined) : undefined;
					return findLiterature(outline, materials, {
						sources: createSources(this.fieldSources(r)),
						model,
						embedder,
						embedQuery: embeddingQuery,
						cutoffYear: config().get<number>('cutoffYear', 0) || undefined,
						bib,
						onProgress: (message) => progress.report({ message }),
						signal: abort.signal,
					});
				},
			);
		} catch (error) {
			if (!/abort/i.test(String(error))) {
				void vscode.window.showErrorMessage(`Couldn't find the literature: ${(error as Error).message}`);
			}
			return;
		}
		fs.writeFileSync(path.join(dir, 'literature.json'), JSON.stringify(result, null, 1));

		// The author chooses: grouped by section, the proposed papers ticked.
		type Pick = vscode.QuickPickItem & { ref?: LiteraturePaper };
		const items: Pick[] = [];
		for (const { group, papers } of result.groups) {
			items.push({ label: group.title, kind: vscode.QuickPickItemKind.Separator });
			for (const p of papers) {
				const meta = [p.paper.year || '', p.paper.journalShort ?? p.paper.journal ?? (p.paper.arxivId ? `arXiv:${p.paper.arxivId}` : ''), p.rating !== undefined ? `rated ${p.rating}/3` : '', p.existingKey ? `in your bibliography as ${p.existingKey}` : ''].filter(Boolean).join(' · ');
				items.push({ label: p.paper.title, description: meta, detail: p.reason ?? p.paper.abstract.slice(0, 160), picked: p.selected, ref: p });
			}
		}
		const picks = await vscode.window.showQuickPick(items, {
			title: 'The reading list: ticked papers go into the bibliography',
			canPickMany: true,
			matchOnDetail: true,
			ignoreFocusOut: true,
		});
		if (!picks) {
			fs.writeFileSync(path.join(dir, 'literature.md'), literatureMarkdown(result));
			return;
		}
		const chosen = new Set(picks.map((p) => p.ref).filter(Boolean));
		for (const { papers } of result.groups) {
			for (const p of papers) {
				p.selected = chosen.has(p);
			}
		}
		const sources = createSources();
		const applied = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Adding the reading list to the bibliography' }, (progress) =>
			applyLiterature(result, bib, sources, (done, total) => progress.report({ message: `${done} of ${total}` })),
		);
		fs.mkdirSync(path.dirname(bibFile), { recursive: true });
		fs.writeFileSync(bibFile, applied.bib);
		fs.writeFileSync(path.join(dir, 'literature.json'), JSON.stringify(result, null, 1));
		fs.writeFileSync(path.join(dir, 'citations.json'), JSON.stringify(applied.citations, null, 1));
		fs.writeFileSync(path.join(dir, 'literature.md'), literatureMarkdown(result, applied.citations));
		fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ version: 1, stage: 'literature', model: model.model, updated: new Date().toISOString(), papers: applied.citations.length, added: applied.added }, null, 1));
		await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(path.join(dir, 'literature.md')));
		const library = 'Read Them into the Library';
		const choice = await vscode.window.showInformationMessage(
			`${applied.citations.length} papers are on the reading list; ${applied.added.length} were added to ${path.basename(bibFile)}. Writing the sections comes next.`,
			...(this.addToLibrary && applied.added.length ? [library] : []),
		);
		if (choice === library && this.addToLibrary) {
			const fresh = result.groups.flatMap((g) => g.papers.filter((p) => p.selected && !p.existingKey).map((p) => p.paper));
			void (async () => {
				for (const p of fresh) {
					await this.addToLibrary!(p);
				}
			})();
		}
	}

	/** The manuscript's .bib: the one it names in \bibliography, else references.bib beside it. */
	private bibFile(manuscript: string): string {
		const tex = fs.existsSync(manuscript) ? fs.readFileSync(manuscript, 'utf8') : '';
		const named = /\\bibliography\{([^},]+)/.exec(tex.replace(/(^|[^\\])%.*$/gm, '$1'))?.[1]?.trim();
		return path.join(path.dirname(manuscript), `${named ? named.replace(/\.bib$/, '') : 'references'}.bib`);
	}

	/** The field's sources, when the wizard made the project; else all of them. */
	private fieldSources(r: string): SourceId[] | undefined {
		try {
			const id = (JSON.parse(fs.readFileSync(path.join(r, '.theoremdesk', 'project.json'), 'utf8')) as { choices?: { fieldId?: string } }).choices?.fieldId;
			return FIELDS.find((f) => f.id === id)?.sources;
		} catch {
			return undefined;
		}
	}
}
