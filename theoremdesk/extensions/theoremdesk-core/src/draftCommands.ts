// Draft the Paper, in the app: gather the project's materials (the author
// checks them), write the outline (the author reviews it), find the
// literature (the author picks the papers), then write the sections (the
// author reviews the new manuscript as a diff). Everything is saved in .theoremdesk/draft/, so each stage can be
// redone or edited before the next. The stages' logic is in draft/.
//
// The model: the one chosen for drafting (theoremdesk.draft.model), which
// can be the agent's model (TheoremDesk Local or an API), a Claude plan
// through Claude Code, or a ChatGPT plan through Codex. Drafting works with
// the local model, but a large model writes far better papers, so with the
// local model TheoremDesk recommends connecting Claude or ChatGPT first.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { createAgentTools } from './agentTools';
import { CliAgent, CliJsonModel, findCli } from './cliModels';
import { gatherMaterials, Materials, materialsMarkdown } from './draft/materials';
import { applyLiterature, CitationEntry, findLiterature, LiteraturePaper, LiteratureResult, literatureMarkdown } from './draft/literature';
import { CompileResult, compileAndFix, savedSection, SectionCheck, SectionContext, sectionFileName, sectionHeader, sectionRefs, sectionsMarkdown, WrittenSection, writeAbstract, writeSection } from './draft/sections';
import { checkCaption, DraftFigure, FigureScript, figureNumbers, figureRuntimeNotes, figuresMarkdown, generatedFigure, manuscriptFigures, placeFigures, planFigures, projectNotebooks, runnableScript, writeFigureScript } from './draft/figures';
import { applyEdit, proposalOpen, readText, reviewProposal } from './editReview';
import { findBundledTools } from './tools';
import { generateOutline, Outline, outlineMarkdown } from './draft/outline';
import { Paper, SourceId } from './literature';
import { embeddingQuery } from './llm';
import { LocalAiService } from './localAiService';
import { createSources } from './sources';
import { Providers } from './providers';
import { FIELDS, JsonModel } from './wizard';
import { authorSections, manuscriptParts, retainsAuthorText, titleKey } from './draft/authorText';
import { refineDraft, refinementMarkdown, RefinementState } from './draft/refinement';
import { DraftStage } from './draft/status';

type DraftModel = 'agent' | 'claude-code' | 'codex';

const NOTES_TEMPLATE = `# Notes for the draft

Anything the paper should say that the project's files don't: the main
idea in your words, results not in a notebook or Lean file, what to stress,
what to leave out. Then run **Draft the Paper** again to gather it.
`;

const nodeFs = {
	exists: (f: string) => fs.existsSync(f),
	readFile: (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : undefined),
	listDir: (d: string) => (fs.existsSync(d) ? fs.readdirSync(d) : []),
};

/** The manuscript's own build files (its PDF, aux, log...), which a compile copy leaves out; figures, PDFs too, are kept. */
export function isBuildOutput(file: string, manuscript: string): boolean {
	const stem = path.join(path.dirname(manuscript), path.basename(manuscript, '.tex'));
	return path.normalize(file).startsWith(`${path.normalize(stem)}.`) && /\.(pdf|aux|log|bbl|blg|out|toc|synctex\.gz|fls|fdb_latexmk)$/.test(file);
}

function root(): string | undefined {
	const uri = vscode.workspace.workspaceFolders?.[0]?.uri; return uri?.scheme === 'file' ? uri.fsPath : undefined;
}

function draftDir(r: string): string {
	return path.join(r, '.theoremdesk', 'draft');
}

function config() {
	return vscode.workspace.getConfiguration('theoremdesk.draft');
}

export class DraftCommands {
	private activity = 0;
	private testModel?: JsonModel;
	private testApprover?: (question: string, diffOpen: boolean) => string | undefined | Promise<string | undefined>;

	/** Exposed by extension.ts only in ExtensionMode.Test. */
	setTesting(model?: JsonModel, approve?: (question: string, diffOpen: boolean) => string | undefined | Promise<string | undefined>): void {
		this.testModel = model;
		this.testApprover = approve;
	}

	private async choose(question: string, options: vscode.MessageOptions, ...choices: string[]): Promise<string | undefined> {
		return this.testApprover ? this.testApprover(question, proposalOpen()) : vscode.window.showInformationMessage(question, options, ...choices);
	}
	private async warn(question: string, options: vscode.MessageOptions, ...choices: string[]): Promise<string | undefined> {
		return this.testApprover ? this.testApprover(question, proposalOpen()) : vscode.window.showWarningMessage(question, options, ...choices);
	}
	private async scriptChoice(choice: PromiseLike<string | undefined>, signal: AbortSignal): Promise<string | undefined> {
		signal.throwIfAborted();
		let stop!: () => void;
		const stopped = new Promise<never>((_resolve, reject) => { stop = () => reject(new Error('Figure approval aborted.')); });
		signal.addEventListener('abort', stop, { once: true });
		try { return await Promise.race([choice, stopped]); } finally { signal.removeEventListener('abort', stop); }
	}
	constructor(
		private readonly providers: Providers,
		private readonly ai: LocalAiService,
		private readonly addToLibrary?: (paper: Paper) => Promise<void>,
		private readonly onProgress?: (stage: DraftStage | undefined, message?: string) => void,
	) {}

	private async track(stage: DraftStage, task: () => Promise<void>): Promise<void> {
		const activity = ++this.activity;
		this.onProgress?.(stage, 'Starting…');
		try { await task(); } finally { if (this.activity === activity) { this.onProgress?.(undefined); } }
	}
	private report(progress: vscode.Progress<{ message?: string }>, stage: DraftStage, message: string): void {
		progress.report({ message }); this.onProgress?.(stage, message);
	}
	async start(): Promise<void> { return this.track('materials', () => this.gather()); }
	async outline(): Promise<void> { return this.track('outline', () => this.writeOutline()); }
	async literature(): Promise<void> { return this.track('literature', () => this.findLiterature()); }
	async figures(): Promise<void> { return this.track('figures', () => this.makeFigures()); }
	async sections(): Promise<void> { return this.track('sections', () => this.writeSections()); }
	async review(): Promise<void> { return this.track('review', () => this.reviewDraft()); }

	/** The drafting model, after recommending Claude or ChatGPT over the local model. */
	private async model(): Promise<JsonModel | undefined> {
		if (this.testModel) { return this.testModel; }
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
	private async gather(): Promise<void> {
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
	private async writeOutline(): Promise<void> {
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
					this.report(progress, 'outline', 'Reading the materials');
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
	private async findLiterature(): Promise<void> {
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
						onProgress: (message) => this.report(progress, 'literature', message),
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
			applyLiterature(result, bib, sources, (done, total) => this.report(progress, 'literature', `${done} of ${total}`)),
		);
		fs.mkdirSync(path.dirname(bibFile), { recursive: true });
		fs.writeFileSync(bibFile, applied.bib);
		fs.writeFileSync(path.join(dir, 'literature.json'), JSON.stringify(result, null, 1));
		fs.writeFileSync(path.join(dir, 'citations.json'), JSON.stringify(applied.citations, null, 1));
		fs.writeFileSync(path.join(dir, 'literature.md'), literatureMarkdown(result, applied.citations));
		fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ version: 1, stage: 'literature', model: model.model, updated: new Date().toISOString(), papers: applied.citations.length, added: applied.added }, null, 1));
		await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(path.join(dir, 'literature.md')));
		const library = 'Read Them into the Library';
		const figures = 'Make the Figures';
		const write = 'Write the Sections';
		const choice = await vscode.window.showInformationMessage(
			`${applied.citations.length} papers are on the reading list; ${applied.added.length} were added to ${path.basename(bibFile)}. The figures come next, then the sections.`,
			figures,
			write,
			...(this.addToLibrary && applied.added.length ? [library] : []),
		);
		if (choice === figures) {
			await this.figures();
		} else if (choice === write) {
			await this.sections();
		} else if (choice === library && this.addToLibrary) {
			const fresh = result.groups.flatMap((g) => g.papers.filter((p) => p.selected && !p.existingKey).map((p) => p.paper));
			void (async () => {
				for (const p of fresh) {
					await this.addToLibrary!(p);
				}
			})();
		}
	}

	/**
	 * Stage 3: the figures. The manuscript's own are kept; each figure the
	 * outline asks for that none of them covers gets a Matplotlib script from
	 * the model, run with TheoremDesk's Python after the author approves it
	 * (a failed script is fixed once, and approved again). The plan is saved
	 * in .theoremdesk/draft/figures.json for Write the Sections to place.
	 */
	private async makeFigures(): Promise<void> {
		const r = root();
		if (!r) {
			return;
		}
		const dir = draftDir(r);
		const loaded = this.loadPlan(r);
		if (!loaded) {
			return;
		}
		const { materials, outline, manuscript } = loaded;
		const figuresDir = path.join(dir, 'figures');
		const previous = this.savedFigures(r, manuscript).filter((f) => f.origin === 'generated');
		let keep: DraftFigure[] = [];
		if (previous.length) {
			const again = 'Make Them Again';
			const use = 'Keep Them';
			const pick = await this.choose(`${previous.length} figure${previous.length === 1 ? ' was' : 's were'} made for this draft already.`, { modal: true, detail: previous.map((f) => `${f.label}: ${f.file}`).join('\n') }, use, again);
			if (!pick) {
				return;
			}
			keep = pick === use ? previous : [];
		}
		const existing = this.manuscriptFiguresOf(r, manuscript, materials).filter((e) => !previous.some((g) => g.file === e.file));
		const plan = planFigures({ ...outline, figures: outline.figures.filter((f) => !keep.some((k) => k.id === f.figure_id)) }, existing);
		const notes = [...plan.notes];
		const perFigure = new Map<string, string[]>();
		let plotReviews = keep.filter((f) => Array.isArray(f.runtimeNotes) && f.runtimeNotes.length > 0).length;
		const made: DraftFigure[] = [...keep];
		const python = findBundledTools(vscode.env.appRoot, process.platform, nodeFs)?.python;
		if (plan.toMake.length && !(python && fs.existsSync(python))) {
			notes.push(`TheoremDesk's Python isn't available, so ${plan.toMake.length} figure${plan.toMake.length === 1 ? '' : 's'} couldn't be made: ${plan.toMake.map((f) => f.figure_id).join(', ')}. Repair the toolchain from the Environment view and run Make the Figures again.`);
		} else if (plan.toMake.length) {
			const model = await this.model();
			if (!model) {
				return;
			}
			const leanProven = outline.results.some((x) => x.evidence === 'proven_in_lean');
			const fileFor = (id: string) => {
				const taken = new Set([...existing.map((e) => path.normalize(e.file)), ...keep.map((k) => path.normalize(k.file))]);
				let name = `figures/${id}.pdf`;
				for (let n = 2; taken.has(path.normalize(name)); n++) {
					name = `figures/${id}-${n}.pdf`;
				}
				return name;
			};
			const run = async (script: FigureScript, file: string, signal: AbortSignal) => {
				const out = path.join(path.dirname(manuscript), file);
				fs.rmSync(out, { force: true });
				const tool = createAgentTools({ root: r, python: python!, sources: [] }).find((t) => t.name === 'run_python')!;
				const output = await tool.run({ code: runnableScript(script.code, out) }, signal);
				const ok = /^Exit 0/.test(output) && fs.existsSync(out) && fs.statSync(out).size > 0;
				return { ok, output: output.replace(/^Exit \d+\n/, '') };
			};
			const scriptPath = (id: string) => path.join(figuresDir, `${id}.py`);
			const save = (s: FigureScript) => {
				fs.mkdirSync(figuresDir, { recursive: true });
				fs.writeFileSync(scriptPath(s.figure.figure_id), `# ${s.figure.figure_id}: ${s.figure.objective}\n# Written by ${model.model} for Draft the Paper. OUT is the figure file; TheoremDesk sets it.\n\n${s.code}\n`);
			};
			try {
				await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Making the figures with ${model.model}`, cancellable: true }, async (progress, token) => {
					const abort = new AbortController();
					token.onCancellationRequested(() => abort.abort());
					let pending: FigureScript[] = [];
					for (const [i, f] of plan.toMake.entries()) {
						this.report(progress, 'figures', `Writing ${f.figure_id} (${i + 1} of ${plan.toMake.length})`);
						const s = await writeFigureScript(model, outline, materials, f, undefined, abort.signal);
						save(s);
						pending.push(s);
					}
					for (let round = 0; round < 2 && pending.length; round++) {
						if (!(await this.approveScripts(pending, scriptPath, round > 0, abort.signal))) {
							notes.push(`Not run: ${pending.map((s) => s.figure.figure_id).join(', ')}. The scripts are in .theoremdesk/draft/figures/.`);
							break;
						}
						const failed: FigureScript[] = [];
						for (const approved of pending) {
							// What runs is the file as approved: the author may have edited it.
							const s = { ...approved, code: readText(scriptPath(approved.figure.figure_id)) };
							this.report(progress, 'figures', `Running ${s.figure.figure_id}`);
							const file = fileFor(s.figure.figure_id);
							const result = await run(s, file, abort.signal);
							if (result.ok) {
								const checked = checkCaption(s.caption, figureNumbers(outline, materials, s.figure), leanProven);
								const fig = generatedFigure(outline, s, file, vscode.workspace.asRelativePath(scriptPath(s.figure.figure_id)), checked.caption);
								made.push(fig);
								const runtimeNotes = figureRuntimeNotes(result.output);
								fig.runtimeNotes = runtimeNotes;
								if (runtimeNotes.length) { plotReviews++; }
								perFigure.set(fig.id, [...s.warnings, ...s.notes, ...checked.notes, ...runtimeNotes, ...(round ? ['Fixed once after an error.'] : [])]);
							} else if (round === 0) {
								this.report(progress, 'figures', `Fixing ${s.figure.figure_id}`);
								const fixed = await writeFigureScript(model, outline, materials, s.figure, { code: s.code, error: result.output }, abort.signal);
								save(fixed);
								failed.push(fixed);
							} else {
								notes.push(`${s.figure.figure_id} couldn't be made: its script failed twice. The last error:\n\n\`\`\`\n${result.output.slice(-800)}\n\`\`\``);
							}
						}
						pending = failed;
					}
				});
			} catch (error) {
				if (/abort/i.test(String(error))) {
					void vscode.window.showInformationMessage('Stopped. The scripts written so far are in .theoremdesk/draft/figures/; run Make the Figures again to finish.');
				} else {
					void vscode.window.showErrorMessage(`Couldn't make the figures: ${(error as Error).message}`);
				}
				return;
			}
		}
		const figures = [...plan.figures, ...made];
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, 'figures.json'), JSON.stringify({ version: 1, figures }, null, 1));
		fs.writeFileSync(path.join(dir, 'figures.md'), figuresMarkdown(outline.title, figures, outline, notes, perFigure));
		fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ version: 1, stage: 'figures', updated: new Date().toISOString(), figures: figures.length, made: made.length }, null, 1));
		await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(path.join(dir, 'figures.md')));
		const write = 'Write the Sections';
		const kept = plan.figures.length;
		const choice = await this.choose(
			`${figures.length} figure${figures.length === 1 ? '' : 's'} for the draft: ${kept} from the manuscript, ${made.length} made. Writing the sections comes next.${plotReviews ? ' Review the plot warnings in the figure report before using these figures.' : ''}`,
			{},
			write,
		);
		if (choice === write) {
			await this.sections();
		}
	}

	/** Ask before running model-written scripts; the author can open them first. */
	private async approveScripts(scripts: FigureScript[], scriptPath: (id: string) => string, fixed: boolean, signal: AbortSignal): Promise<boolean> {
		const runIt = 'Run';
		const open = 'Open the Scripts';
		for (;;) {
			signal.throwIfAborted();
			const warnings = scripts.flatMap((s) => s.warnings.map((w) => `${s.figure.figure_id}: ${w}`));
			const pick = await this.scriptChoice(this.warn(
				fixed ? `${scripts.length} figure script${scripts.length === 1 ? '' : 's'} failed and ${scripts.length === 1 ? 'was' : 'were'} fixed by the model. Run ${scripts.length === 1 ? 'it' : 'them'} again?` : `Run ${scripts.length} figure script${scripts.length === 1 ? '' : 's'} with TheoremDesk's Python?`,
				{
					modal: true,
					detail: `The model wrote ${scripts.length === 1 ? 'this script' : 'these scripts'}; each should only draw one plot and save it in the manuscript's figures folder.\n\n${scripts.map((s) => `${s.figure.figure_id}: ${s.figure.objective}`).join('\n')}${warnings.length ? `\n\nCheck first:\n${warnings.join('\n')}` : ''}`,
				},
				runIt,
				open,
			), signal);
			if (pick !== open) {
				return pick === runIt;
			}
			for (const s of scripts) {
				await vscode.window.showTextDocument(vscode.Uri.file(scriptPath(s.figure.figure_id)), { preview: false });
			}
			// A non-modal choice lets the author actually edit the open files.
			const edited = await this.scriptChoice(this.choose('Edit the scripts, then choose Run Edited Scripts. Unsaved edits are included.', {}, 'Run Edited Scripts', 'Cancel'), signal);
			return edited === 'Run Edited Scripts';
		}
	}

	/** The materials, outline and manuscript, or a message saying what to do first. */
	private loadPlan(r: string): { materials: Materials; outline: Outline; manuscript: string } | undefined {
		const dir = draftDir(r);
		let materials: Materials;
		let outline: Outline;
		try {
			materials = JSON.parse(fs.readFileSync(path.join(dir, 'materials.json'), 'utf8')) as Materials;
			outline = JSON.parse(fs.readFileSync(path.join(dir, 'outline.json'), 'utf8')) as Outline;
		} catch {
			void vscode.window.showWarningMessage('Write the outline first (Draft the Paper): the figures and sections follow it.');
			return undefined;
		}
		const manuscript = path.join(r, materials.manuscript?.file ?? 'manuscript/main.tex');
		if (!fs.existsSync(manuscript)) {
			void vscode.window.showWarningMessage(`The manuscript ${materials.manuscript?.file ?? 'manuscript/main.tex'} is missing. Run Draft the Paper again to gather the materials.`);
			return undefined;
		}
		return { materials, outline, manuscript };
	}

	/** The manuscript's figures, each linked to the notebook or script that makes its graphic. */
	private manuscriptFiguresOf(r: string, manuscript: string, materials: Materials) {
		const sources = projectNotebooks(r);
		const texts = new Map(sources.map((s) => [s, nodeFs.readFile(path.join(r, s)) ?? '']));
		// The whole file name, as a notebook writes it ("pendulum_period.pdf"): a bare stem like "Pendulum" is just a word.
		const mentions = (s: string, file: string) => texts.get(s)?.includes(path.basename(file)) ?? false;
		return manuscriptFigures(readText(manuscript), materials, (file) => sources.find((s) => mentions(s, file)), mentions);
	}

	/** figures.json's figures whose graphic files still exist (manuscript figures as saved). */
	private savedFigures(r: string, manuscript: string): DraftFigure[] {
		try {
			const saved = JSON.parse(fs.readFileSync(path.join(draftDir(r), 'figures.json'), 'utf8')) as { figures: DraftFigure[] };
			return saved.figures.filter((f) => f.origin === 'manuscript' || fs.existsSync(path.join(path.dirname(manuscript), f.file)));
		} catch {
			return [];
		}
	}

	/**
	 * Stage 4: the sections, one at a time, each checked and saved in
	 * .theoremdesk/draft/sections/ (so a stopped run resumes); then the
	 * abstract, the manuscript assembled and compiled in a copy (errors sent
	 * back to the section they're in), and the new manuscript shown as a diff
	 * to apply, undoably.
	 */
	private async writeSections(): Promise<void> {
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
			void vscode.window.showWarningMessage('Write the outline first (Draft the Paper): the sections follow it.');
			return;
		}
		let citations: CitationEntry[] = [];
		try {
			citations = JSON.parse(fs.readFileSync(path.join(dir, 'citations.json'), 'utf8')) as CitationEntry[];
		} catch {
			const find = 'Find the Literature';
			const without = 'Write Without Citations';
			const pick = await vscode.window.showWarningMessage('There is no reading list yet, so the sections would cite nothing.', { modal: true }, find, without);
			if (pick === find) {
				await this.literature();
				return;
			}
			if (pick !== without) {
				return;
			}
		}
		const manuscript = path.join(r, materials.manuscript?.file ?? 'manuscript/main.tex');
		if (!fs.existsSync(manuscript)) {
			void vscode.window.showWarningMessage(`The manuscript ${materials.manuscript?.file ?? 'manuscript/main.tex'} is missing. Run Draft the Paper again to gather the materials.`);
			return;
		}
		const original = readText(manuscript);
		const ownership = this.authorText(r, original);
		const ownedAbstract = this.authorAbstract(r, original);
		const kept = new Map<number, string>();
		const extra: WrittenSection[] = [];
		for (const section of ownership) {
			const index = outline.sections.findIndex((s, i) => titleKey(s.title) === titleKey(section.title) && !kept.has(i));
			if (index >= 0) { kept.set(index, section.tex); }
			else {
				const i = outline.sections.length + extra.length;
				kept.set(i, section.tex);
				extra.push({ index: i, title: section.title, tex: section.tex, changes: ['Kept an author section not named in the outline.'] });
			}
		}

		// The figures: the manuscript's own, read afresh, and those Make the Figures made.
		const madeFigures = this.savedFigures(r, manuscript).filter((f) => f.origin === 'generated');
		const figurePlan = planFigures(
			{ ...outline, figures: outline.figures.filter((f) => !madeFigures.some((m) => m.id === f.figure_id)) },
			this.manuscriptFiguresOf(r, manuscript, materials).filter((e) => !madeFigures.some((m) => m.file === e.file)),
		);
		if (figurePlan.toMake.length && !fs.existsSync(path.join(dir, 'figures.json'))) {
			const make = 'Make the Figures';
			const without = 'Write Without Them';
			const pick = await this.choose(
				`The outline asks for ${figurePlan.toMake.length} figure${figurePlan.toMake.length === 1 ? '' : 's'} the manuscript doesn't have yet.`,
				{ modal: true, detail: figurePlan.toMake.map((f) => `${f.figure_id}: ${f.objective}`).join('\n') },
				make,
				without,
			);
			if (pick === make) {
				await this.figures();
				return;
			}
			if (pick !== without) {
				return;
			}
		}
		const figures = [...figurePlan.figures, ...madeFigures.map((f) => ({ ...f, section: Math.min(f.section, outline.sections.length - 1) }))]
			.filter((f) => !ownership.some((s) => s.tex.includes(`\\label{${f.label}}`)));

		// Resume: sections already written for this outline are kept, unless the author asks otherwise.
		const sectionsDir = path.join(dir, 'sections');
		const files = outline.sections.map((s, i) => path.join(sectionsDir, sectionFileName(i, s.title)));
		const saved = outline.sections.map((s, i) => savedSection(fs.existsSync(files[i]) ? fs.readFileSync(files[i], 'utf8') : undefined, s.title));
		const done = saved.filter((s, i) => s !== undefined || kept.has(i)).length;
		let rewrite = false;
		if (done) {
			const resume = done === outline.sections.length ? 'Use Them' : `Write the Other ${outline.sections.length - done}`;
			const all = 'Rewrite All';
			const pick = await this.choose(`${done} of ${outline.sections.length} sections are already written for this outline.`, { modal: true, detail: 'Edit them in .theoremdesk/draft/sections/ before assembling, if you like. Existing author sections are kept even when rewriting.' }, resume, all);
			if (!pick) {
				return;
			}
			rewrite = pick === all;
		}
		const model = await this.model();
		if (!model) {
			return;
		}
		let checks: Record<string, string[]> = {};
		try {
			checks = JSON.parse(fs.readFileSync(path.join(sectionsDir, 'checks.json'), 'utf8'));
		} catch {
			// none yet
		}
		const mode = config().get<'math-physics' | 'ml'>('mode', 'math-physics');
		const ctx: SectionContext = { outline, materials, citations, written: new Map(kept), mode, figures, authorSections: kept };
		const started = Date.now();
		let result: { written: WrittenSection[]; abstract: SectionCheck; compiled: CompileResult } | undefined;
		try {
			result = await vscode.window.withProgress(
				{ location: vscode.ProgressLocation.Notification, title: `Writing the sections with ${model.model}`, cancellable: true },
				async (progress, token) => {
					const abort = new AbortController();
					token.onCancellationRequested(() => abort.abort());
					const written: WrittenSection[] = [];
					fs.mkdirSync(sectionsDir, { recursive: true });
					for (const [i, s] of outline.sections.entries()) {
						const old = rewrite ? undefined : saved[i];
						if (kept.has(i)) {
							written.push(await writeSection(model, ctx, i, abort.signal));
						} else if (old !== undefined) {
							written.push({ index: i, title: s.title, tex: placeFigures(sectionRefs(old, ctx, i).tex, figures, i).tex, changes: checks[files[i]] ?? [] });
						} else {
							this.report(progress, 'sections', `Section ${i + 1} of ${outline.sections.length}: ${s.title}`);
							const w = await writeSection(model, ctx, i, abort.signal);
							fs.writeFileSync(files[i], `${sectionHeader(s.title)}${w.tex}`);
							checks[files[i]] = w.changes;
							fs.writeFileSync(path.join(sectionsDir, 'checks.json'), JSON.stringify(checks, null, 1));
							written.push(w);
						}
						ctx.written.set(i, written[written.length - 1].tex);
					}
					this.report(progress, 'sections', 'Writing the abstract');
					const existingAbstract = /\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/.exec(original)?.[1];
					const keepAbstract = !!existingAbstract?.replace(/(^|[^\\])%.*$/gm, '$1').trim();
					const abstract: SectionCheck = keepAbstract ? { tex: existingAbstract!, changes: ['Kept the existing abstract unchanged.'] } : await writeAbstract(model, ctx, abort.signal);
					const compiled = await compileAndFix(model, ctx, original, [...written, ...extra], keepAbstract ? undefined : abstract.tex, (text) => this.compileCopy(manuscript, text, abort.signal), {
						fileName: path.basename(manuscript),
						signal: abort.signal,
						onProgress: (message) => this.report(progress, 'sections', message),
					});
					// Keep the fixes in the saved sections.
					for (const w of compiled.written) {
						if (kept.has(w.index)) { continue; }
						fs.writeFileSync(files[w.index], `${sectionHeader(w.title)}${w.tex}`);
						checks[files[w.index]] = w.changes;
					}
					fs.writeFileSync(path.join(sectionsDir, 'checks.json'), JSON.stringify(checks, null, 1));
					return { written: compiled.written, abstract, compiled };
				},
			);
		} catch (error) {
			if (!/abort/i.test(String(error))) {
				void vscode.window.showErrorMessage(`Couldn't write the sections: ${(error as Error).message}`);
			} else {
				void vscode.window.showInformationMessage('Stopped. The sections written so far are saved; run Write the Sections again to continue.');
			}
			return;
		}
		const { written, abstract, compiled } = result;
		const notes = [...compiled.assembled.notes];
		if (compiled.compiled === true) {
			const undef = [...new Set([...compiled.report.matchAll(/(Reference|Citation) `([^']+)'[^\n]*undefined/g)].map((m) => `${m[1].toLowerCase()} \`${m[2]}\``))];
			notes.push(undef.length ? `The manuscript compiles with pdflatex, but ${undef.length === 1 ? 'one reference is' : `${undef.length} references are`} undefined (shown as ?? in the PDF): ${undef.join(', ')}.` : 'The manuscript compiles with pdflatex.');
		} else if (compiled.compiled === false) {
			notes.push(`The manuscript does not compile yet:\n\n\`\`\`\n${compiled.report.slice(0, 1500)}\n\`\`\``);
		} else {
			notes.push(compiled.report);
		}
		notes.push(`Took ${Math.round((Date.now() - started) / 60000)} min with ${model.model}.`);
		fs.writeFileSync(path.join(dir, 'main.tex'), compiled.assembled.text);
		fs.writeFileSync(path.join(dir, 'sections.md'), sectionsMarkdown(outline.title, written, notes, abstract.changes));
		fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ version: 1, stage: 'sections', model: model.model, updated: new Date().toISOString(), sections: written.length, compiles: compiled.compiled ?? null }, null, 1));
		await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(path.join(dir, 'sections.md')));

		const rel = vscode.workspace.asRelativePath(manuscript);
		const flagged = written.reduce((n, w) => n + w.changes.length, 0) + abstract.changes.length;
		const apply = 'Apply';
		const choice = await reviewProposal(manuscript, compiled.assembled.text, 'the drafted sections', async () =>
			this.choose(
				`Apply the drafted sections to ${rel}?`,
				{
					modal: true,
					detail: `The new manuscript is open as a diff: the right side is what ${path.basename(manuscript)} will be. ${compiled.compiled === true ? 'It compiles. ' : compiled.compiled === false ? "It doesn't compile yet (see sections.md). " : ''}${flagged ? `TheoremDesk's checks made or flagged ${flagged} change${flagged === 1 ? '' : 's'}, listed in sections.md; lines to check are marked % TheoremDesk. ` : ''}You can undo it afterwards with Ctrl+Z in the file.`,
				},
				apply,
			),
		);
		if (choice === apply) {
			if (readText(manuscript) !== original || !retainsAuthorText(compiled.assembled.text, ownership.map((s) => s.tex))) {
				void vscode.window.showWarningMessage('The manuscript changed while drafting, or author text could not be preserved. The proposal is saved; compare it with your latest manuscript before applying it.');
				return;
			}
			await applyEdit(manuscript, compiled.assembled.text);
			this.saveOwnership(r, readText(manuscript), [...ownership.map((s) => s.tex), ...(ownedAbstract ? [ownedAbstract] : [])]);
			const review = 'Review and Revise';
			if ((await this.choose(`The draft is in ${rel}. Check the lines marked % TheoremDesk, then review and revise it.`, {}, review)) === review) { await this.review(); }
		} else {
			void vscode.window.showInformationMessage('Not applied. The assembled draft is saved in .theoremdesk/draft/main.tex, and the sections in .theoremdesk/draft/sections/.');
		}
	}

	/** Existing sections are author-owned unless they match the last applied draft. */
	private authorText(r: string, current: string) {
		const dir = draftDir(r);
		let applied: string | undefined;
		let protectedText: string[] = [];
		try {
			applied = fs.readFileSync(path.join(dir, 'applied.tex'), 'utf8');
			protectedText = JSON.parse(fs.readFileSync(path.join(dir, 'author-text.json'), 'utf8'));
			if (!Array.isArray(protectedText) || !protectedText.every((s) => typeof s === 'string')) { throw new Error('Invalid ownership metadata'); }
		} catch { applied = undefined; protectedText = []; /* Unknown ownership: preserve everything. */ }
		return authorSections(current, applied, protectedText);
	}

	private saveOwnership(r: string, applied: string, protectedText: string[]): void {
		// Keep the exact current section on subsequent runs, including additions
		// around an author's original text made in this accepted draft.
		const kept = manuscriptParts(applied).sections.filter((s) => protectedText.some((p) => s.tex.replace(/\r\n/g, '\n').includes(p.replace(/\r\n/g, '\n')))).map((s) => s.tex);
		const abstract = /\\begin\{abstract\}[\s\S]*?\\end\{abstract\}/.exec(applied)?.[0];
		if (abstract && protectedText.some((p) => p.replace(/\r\n/g, '\n') === abstract.replace(/\r\n/g, '\n'))) { kept.push(abstract); }
		fs.writeFileSync(path.join(draftDir(r), 'author-text.json'), JSON.stringify(kept, null, 1));
		fs.writeFileSync(path.join(draftDir(r), 'applied.tex'), applied);
	}

	private authorAbstract(r: string, current: string): string | undefined {
		const abstract = /\\begin\{abstract\}[\s\S]*?\\end\{abstract\}/.exec(current)?.[0];
		if (!abstract) { return undefined; }
		try {
			const applied = fs.readFileSync(path.join(draftDir(r), 'applied.tex'), 'utf8');
			const kept: unknown = JSON.parse(fs.readFileSync(path.join(draftDir(r), 'author-text.json'), 'utf8'));
			if (!Array.isArray(kept) || !kept.every((s) => typeof s === 'string')) { return abstract; }
			return applied.includes(abstract) && !kept.includes(abstract) ? undefined : abstract;
		} catch { return abstract; }
	}

	/** Phase 4: score, revise, compile and re-score; the author applies the final diff. */
	private async reviewDraft(): Promise<void> {
		const r = root();
		if (!r) { return; }
		const dir = draftDir(r);
		let materials: Materials, outline: Outline;
		let citations: CitationEntry[] = [];
		try {
			materials = JSON.parse(fs.readFileSync(path.join(dir, 'materials.json'), 'utf8'));
			outline = JSON.parse(fs.readFileSync(path.join(dir, 'outline.json'), 'utf8'));
		} catch { void vscode.window.showWarningMessage('Gather the materials and write the outline before reviewing a draft.'); return; }
		try { citations = JSON.parse(fs.readFileSync(path.join(dir, 'citations.json'), 'utf8')); } catch { /* no reading list */ }
		const manuscript = path.join(r, materials.manuscript?.file ?? 'manuscript/main.tex');
		if (!fs.existsSync(manuscript)) { void vscode.window.showWarningMessage('The manuscript is missing.'); return; }
		const source = readText(manuscript);
		const protectedText = this.authorText(r, source).map((s) => s.tex);
		const abstract = this.authorAbstract(r, source);
		if (abstract) { protectedText.push(abstract); }
		const ctx: SectionContext = { materials, outline, citations, written: new Map(), mode: config().get<'math-physics' | 'ml'>('mode', 'math-physics') };
		const checkpointFile = path.join(dir, 'review.json');
		let resume: RefinementState | undefined;
		try { resume = JSON.parse(fs.readFileSync(checkpointFile, 'utf8')); } catch { /* no prior review */ }
		if (resume?.source === source) {
			const use = resume.complete ? 'Use Saved Review' : 'Resume Review';
			const pick = await this.choose(resume.complete ? 'A completed review is saved for this manuscript.' : 'A stopped review is saved for this manuscript.', { modal: true }, use, 'Start Again');
			if (!pick) { return; }
			if (pick !== use) { resume = undefined; }
		} else { resume = undefined; }
		const model = await this.model();
		if (!model) { return; }
		let result: RefinementState;
		try {
			result = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Reviewing the draft with ${model.model}`, cancellable: true }, async (progress, token) => {
				const abort = new AbortController();
				const cancellation = token.onCancellationRequested(() => abort.abort());
				if (token.isCancellationRequested) { abort.abort(); }
				try {
					return await refineDraft(model, ctx, source, (text) => this.compileCopy(manuscript, text, abort.signal), {
						signal: abort.signal, protectedText, resume, onProgress: (message) => this.report(progress, 'review', message),
						onCheckpoint: (state) => {
							fs.writeFileSync(checkpointFile, JSON.stringify(state, null, 1));
							fs.writeFileSync(path.join(dir, 'reviewed.tex'), state.text);
							fs.writeFileSync(path.join(dir, 'review.md'), refinementMarkdown(state));
							fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ version: 1, stage: 'review', model: model.model, updated: new Date().toISOString(), rounds: state.rounds.length, complete: state.complete }, null, 1));
						},
					});
				} finally { cancellation.dispose(); }
			});
		} catch (error) {
			if (/abort/i.test(String(error))) { void vscode.window.showInformationMessage('Stopped. Completed review rounds are saved; run Review and Revise again to resume.'); }
			else { void vscode.window.showErrorMessage(`Couldn't review the draft: ${(error as Error).message}`); }
			return;
		}
		await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(path.join(dir, 'review.md')));
		if (result.text === source) { void vscode.window.showInformationMessage('Review saved in review.md. No revision passed the checks and improved the scores; your manuscript is unchanged.'); return; }
		const choice = await reviewProposal(manuscript, result.text, 'reviewed draft', async () => this.choose('Apply the reviewed draft?', {
			modal: true, detail: 'The right side shows the kept revisions. Author text is preserved. Scores and rejected proposals are in review.md and review.json. Ctrl+Z undoes application.',
		}, 'Apply'));
		if (choice === 'Apply') {
			if (readText(manuscript) !== source) { void vscode.window.showWarningMessage('The manuscript changed during review. The proposal is saved in reviewed.tex; review it against your latest edits.'); return; }
			await applyEdit(manuscript, result.text);
			this.saveOwnership(r, readText(manuscript), protectedText);
			void vscode.window.showInformationMessage('Applied the reviewed draft. Ctrl+Z undoes the change.');
		}
	}

	private isLocal(model: JsonModel): boolean {
		return !(model instanceof CliJsonModel) && this.providers.current() === 'local';
	}

	/** Compile `text` as the manuscript, in a temporary copy of its folder, with the agent's compile_latex tool. */
	private async compileCopy(manuscript: string, text: string, signal?: AbortSignal): Promise<string> {
		const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-draft-compile-'));
		try {
			const folder = path.join(temp, 'manuscript');
			fs.cpSync(path.dirname(manuscript), folder, { recursive: true, filter: (src) => !isBuildOutput(src, manuscript) });
			fs.writeFileSync(path.join(folder, path.basename(manuscript)), text);
			const bundled = findBundledTools(vscode.env.appRoot, process.platform, nodeFs);
			const tool = createAgentTools({ root: temp, python: '', sources: [], texBin: bundled?.texBin }).find((t) => t.name === 'compile_latex')!;
			return await tool.run({ path: `manuscript/${path.basename(manuscript)}` }, signal ?? new AbortController().signal);
		} finally {
			fs.rmSync(temp, { recursive: true, force: true });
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
