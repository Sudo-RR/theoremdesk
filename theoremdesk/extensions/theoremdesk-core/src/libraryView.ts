// The Library view: the literature database (library.ts) in the app.
// Papers are added from the Literature view, from a project's .bib, or as
// local PDFs; their text is read and embedded with the local models, and
// the library can then be searched by meaning or asked questions, with
// answers citing paper and page.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { displayName, indexBib, Paper, parseArxivId, parseDoi } from './literature';
import { checkPdf, retain, downloadPdf, Library, LibraryPaper, pdfPages, pdfUrl, SearchHit } from './library';
import { LocalAiService } from './localAiService';
import { hash } from './corpus';
import { proposal } from './evidence';
import { reviewProposal } from './editReview';
import { SearchOptions } from './retrieval';
import { askLibrary } from './rag';
import { createSources, lookupPaper } from './sources';
import { dataDirectory, findBundledTools } from './tools';

type Item = { kind: 'paper'; paper: LibraryPaper } | { kind: 'note'; label: string; command?: vscode.Command };

const nodeFs = {
	exists: (f: string) => fs.existsSync(f),
	readFile: (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : undefined),
	listDir: (d: string) => (fs.existsSync(d) ? fs.readdirSync(d) : []),
};

export class LibraryView implements vscode.TreeDataProvider<Item>, vscode.Disposable {
	private readonly library = new Library(path.join(dataDirectory(process.platform, process.env, os.homedir()), 'library'));
	private readonly changed = new vscode.EventEmitter<Item | undefined>();
	readonly onDidChangeTreeData = this.changed.event;
	private busy: string | undefined;
	/** One paper at a time: the embedding model and the library files are shared. */
	private queue: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly context: vscode.ExtensionContext,
		private readonly ai: LocalAiService,
	) {}

	/** The library itself, for the agent's search_library tool. */
	libraryStore(): Library {
		return this.library;
	}

	dispose(): void {
		this.changed.dispose();
	}

	getTreeItem(item: Item): vscode.TreeItem {
		if (item.kind === 'note') {
			const tree = new vscode.TreeItem(item.label);
			tree.command = item.command;
			tree.iconPath = item.command ? new vscode.ThemeIcon('add') : new vscode.ThemeIcon('loading~spin');
			return tree;
		}
		const p = item.paper;
		const tree = new vscode.TreeItem(p.title);
		const names = p.authors.map(displayName);
		tree.description = `${names.length > 2 ? `${names[0]} et al.` : names.join(', ')} · ${p.year || ''} · ${p.text === 'pdf' ? `${p.pages} pages` : 'abstract only'}`;
		tree.iconPath = new vscode.ThemeIcon(p.text === 'pdf' ? 'file-pdf' : 'note');
		tree.tooltip = `${p.title}\n${names.join(', ')}\n${p.chunks} passages indexed from ${p.text === 'pdf' ? 'the full text' : 'the abstract (no free PDF found)'}`;
		tree.contextValue = 'libraryPaper';
		tree.command = { command: 'theoremdesk.library.open', title: 'Open', arguments: [item] };
		return tree;
	}

	getChildren(item?: Item): Item[] {
		if (item) {
			return [];
		}
		const notes: Item[] = this.library.warning ? [{kind:'note',label:this.library.warning}] : this.busy ? [{ kind: 'note', label: this.busy }] : [];
		const papers = this.library.list().map((paper): Item => ({ kind: 'paper', paper }));
		return [...notes, ...papers];
	}

	private refresh(): void {
		this.changed.fire(undefined);
	}

	private python(): { python: string; script: string } {
		const tools = findBundledTools(vscode.env.appRoot, process.platform, nodeFs);
		return { python: tools?.python ?? (process.platform === 'win32' ? 'python' : 'python3'), script: this.context.asAbsolutePath(path.join('scripts', 'pdf_text.py')) };
	}

	/** Read a paper's text (its free PDF, else its abstract) and index it. */
	private async ingest(paper: Paper & { file?: string }, pdfFile?: string): Promise<LibraryPaper> {
		return vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:'Indexing '+shorten(paper.title),cancellable:true},async(_,token)=>{
			const controller=new AbortController();
			const cancel=token.onCancellationRequested(()=>controller.abort());
			try {return await this.indexPaper(paper,pdfFile,controller.signal);}
			finally {cancel.dispose();}
		});
	}

	private async indexPaper(paper: Paper & {file?:string},pdfFile:string|undefined,signal:AbortSignal):Promise<LibraryPaper> {
		let pages: string[] | undefined;
		let file = pdfFile;
		const url = pdfFile ? undefined : pdfUrl(paper);
		if (url) {
			try {
				file = await downloadPdf(url,fetch,signal);
			} catch {
				signal.throwIfAborted();
				file = undefined; // fall back to the abstract
			}
		}
		if (file) {
			const { python, script } = this.python();
			try {
				checkPdf(file);
				const managed = retain(this.library.dir,fs.readFileSync(file),'pdf');
				pages = await pdfPages(python, script, managed,signal);
				paper = {...paper,file:managed};
			} catch (err) {
				signal.throwIfAborted();
				if (!paper.abstract) throw err;
				void vscode.window.showWarningMessage('Unreadable PDF. Indexing the abstract only.');
			} finally {
				if (!pdfFile) {
					fs.rmSync(path.dirname(file), { recursive: true, force: true });
				}
			}
		}
		signal.throwIfAborted();
		const embedder = await this.ai.client('embedding');
		return this.library.add(paper, pages, embedder, (done, total) => {
			this.busy = `Indexing ${shorten(paper.title)} (${done}/${total})`;
			this.refresh();
		},signal);
	}

	private enqueue<T>(label: string, work: () => Promise<T>): Promise<T> {
		const run = async () => {
			this.busy = label;
			this.refresh();
			try {
				return await work();
			} finally {
				this.busy = undefined;
				this.refresh();
			}
		};
		const result = this.queue.then(run, run);
		this.queue = result.catch(() => undefined);
		return result;
	}

	/** Add a paper from the Literature view (or any Paper). */
	async addPaper(arg: { paper?: Paper } | Paper | undefined, quiet = false): Promise<void> {
		const paper = arg && 'paper' in arg && arg.paper ? arg.paper : (arg as Paper | undefined);
		if (!paper?.title) {
			return;
		}
		try {
			const entry = await this.enqueue(`Reading ${shorten(paper.title)}`, () => this.ingest(paper));
			if (!quiet) {
				void vscode.window.showInformationMessage(
					`Added "${shorten(entry.title)}" to the library (${entry.text === 'pdf' ? `${entry.pages} pages` : 'abstract only: no free PDF'}).`,
				);
			}
		} catch (error) {
			void vscode.window.showErrorMessage(`Couldn't add "${shorten(paper.title)}" to the library: ${(error as Error).message}`);
		}
	}

	/** Add every paper the project's .bib files cite (by arXiv ID or DOI). */
	async addIdentifier() {
		const value=await vscode.window.showInputBox({title:'Look up online',prompt:'arXiv identifier, URL or DOI'});
		if(!value) return;
		const paper=await lookupPaper(createSources(),value);
		if(!paper) {void vscode.window.showWarningMessage('No matching bibliographic record found.');return;}
		const version=parseDoi(value)?undefined:parseArxivId(value)?.version;
		if(version && version!==paper.version) {
			paper.version=version;
			paper.abstract=''; // a more recent abstract is not evidence for this revision
		}
		if(await vscode.window.showInformationMessage(paper.title,{modal:true,detail:'Download available PDF or index the abstract locally? '+(paper.doi??paper.arxivId??'')},'Add')) await this.addPaper(paper);
	}

	async addBibliography(): Promise<void> {
		const files = await vscode.workspace.findFiles('**/*.bib', '**/{node_modules,.lake,build}/**', 20);
		const bib = files.filter(f=>f.scheme==='file').map((f) => fs.readFileSync(f.fsPath, 'utf8')).join('\n');
		const index = indexBib(bib);
		const ids = [...[...index.eprints].map((id) => `arXiv:${id}`), ...[...index.dois].map((doi) => `doi:${doi}`)];
		const missing = ids.filter((id) => !this.library.has(id.startsWith('arXiv:') ? { arxivId: id.slice(6) } : { doi: id.slice(4) }));
		if (missing.length === 0) {
			void vscode.window.showInformationMessage(
				ids.length === 0 ? 'No .bib file here cites papers by arXiv ID or DOI.' : `All ${ids.length} papers the bibliography cites are already in the library.`,
			);
			return;
		}
		if(missing.length>100) {void vscode.window.showWarningMessage('Select a bibliography with at most 100 new records per import.');return;}
		if(!await vscode.window.showInformationMessage('Look up '+missing.length+' identifiers online and download available papers?',{modal:true},'Import')) return;
		const sources = createSources();
		let added = 0;
		const failed: string[] = [];
		await vscode.window.withProgress(
			{ location: vscode.ProgressLocation.Notification, title: 'Adding the bibliography to the library', cancellable: true },
			async (progress, token) => {
				for (const [i, id] of missing.entries()) {
					if (token.isCancellationRequested) {
						break;
					}
					progress.report({ message: `${i + 1} of ${missing.length}: ${id}`, increment: 100 / missing.length });
					try {
						const paper = await lookupPaper(sources, id);
						if (!paper?.title) {
							throw new Error('not found');
						}
						await this.enqueue(`Reading ${shorten(paper.title)}`, () => this.ingest(paper));
						added++;
					} catch {
						failed.push(id);
					}
				}
			},
		);
		void vscode.window.showInformationMessage(
			`Added ${added} paper${added === 1 ? '' : 's'} to the library.${failed.length ? ` Couldn't add ${failed.join(', ')}.` : ''}`,
		);
	}

	async rebuild() {
		await this.enqueue('Rebuilding embeddings',async()=>this.library.rebuild(await this.ai.client('embedding')));
	}

	async addPdf(): Promise<void> {
		const picked = await vscode.window.showOpenDialog({ canSelectMany: true, filters: { PDF: ['pdf'] }, title: 'Add PDFs to the library' });
		if ((picked?.length??0)>25) throw Error('Select up to 25 PDFs at once');
		for (const uri of picked ?? []) {
			if (uri.scheme !== 'file' || fs.statSync(uri.fsPath).size > 64*1024*1024) throw Error('Choose local PDFs up to 64 MiB');
			const file = uri.fsPath;
			const title = await vscode.window.showInputBox({ title: `Title of ${path.basename(file)}`, value: path.basename(file, '.pdf').replace(/[_-]+/g, ' ') });
			if (!title) {
				continue;
			}
			const authors = (await vscode.window.showInputBox({ title: 'Authors (comma separated, optional)' })) ?? '';
			const year = Number(await vscode.window.showInputBox({ title: 'Year (optional)' })) || 0;
			const paper = {
				source: 'arxiv' as const,
				id: file,
				title,
				authors: authors.split(',').map((a) => a.trim()).filter(Boolean),
				abstract: '',
				year,
				url: vscode.Uri.file(file).toString(),
				file,
			};
			try {
				await this.enqueue(`Reading ${shorten(title)}`, () => this.ingest(paper, file));
			} catch (error) {
				void vscode.window.showErrorMessage(`Couldn't add ${path.basename(file)}: ${(error as Error).message}`);
			}
		}
	}

	remove(item: Item | undefined): void {
		if (item?.kind === 'paper' && this.library.remove(item.paper.key)) {
			this.refresh();
		}
	}

	async open(item: Item | undefined, page?: number): Promise<void> {
		if (item?.kind !== 'paper') {
			return;
		}
		const p = item.paper;
		if (p.file) {
			if (!p.file.toLowerCase().endsWith('.pdf') || !fs.existsSync(p.file) || (p.sourceHash && hash(fs.readFileSync(p.file))!==p.sourceHash)) {
				void vscode.window.showWarningMessage('Original PDF missing or changed. Reimport the original to restore access.');
				return;
			}
			await vscode.env.openExternal(vscode.Uri.file(p.file).with({fragment:page?'page='+page:''}));
			return;
		}
		const url=p.arxivId && /^(?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(v\d+)?$/i.test(p.arxivId) ? 'https://arxiv.org/abs/'+p.arxivId :
			p.doi && /^10\.\d{4,9}\//.test(p.doi) ? 'https://doi.org/'+encodeURIComponent(p.doi) : undefined;
		if (url && await vscode.window.showInformationMessage('Open bibliographic record online?',{modal:true},'Open')) await vscode.env.openExternal(vscode.Uri.parse(url));
		else if (!url) void vscode.window.showWarningMessage('Original unavailable.');
	}

	private emptyLibrary() {
		if (this.library.size.papers) return false;
		void vscode.window.showInformationMessage(this.library.warning ?? 'The library is empty. Add papers first.');
		return true;
	}

	private async options():Promise<SearchOptions|undefined> {
		const scope=await vscode.window.showQuickPick(['Whole library','Selected papers','Project bibliography'],{title:'Local evidence scope'});
		if (!scope) return;
		let papers:string[]|undefined;
		if (scope==='Selected papers') {
			const picks=await vscode.window.showQuickPick(this.library.list().map(p=>({label:p.title,description:p.key})),{canPickMany:true});
			if(!picks) return;
			papers=picks.map(p=>p.description);
		} else if(scope==='Project bibliography') {
			const uris=await vscode.workspace.findFiles('**/*.bib','**/{node_modules,.lake,build,.git}/**');
			const index=indexBib((await Promise.all(uris.filter(u=>u.scheme==='file').map(async u=>(await vscode.workspace.openTextDocument(u)).getText()))).join('\n'));
			papers=this.library.list().filter(p=>p.doi&&index.dois.has(p.doi)||p.arxivId&&index.eprints.has(p.arxivId)).map(p=>p.key);
		}
		if(papers && !papers.length) {void vscode.window.showInformationMessage('No indexed papers in this scope.');return;}
		const mode=await vscode.window.showQuickPick(['Default (dense with lexical fallback)','lexical','hybrid','dense'],{title:'Local retrieval'});
		if(mode) return {papers,mode:mode.startsWith('Default')?undefined:mode as SearchOptions['mode']};
	}

	private async inspect(h:SearchHit, editor?:vscode.TextEditor) {
		const action=await vscode.window.showInformationMessage(h.paper.title,{modal:true,detail:[h.paper.authors.join(', '),h.paper.year,pageLabel(h),h.chunk.text,h.chunk.id].join('\n')},'Open Source','Propose Citation');
		if(action==='Open Source') return this.open({kind:'paper',paper:h.paper},h.chunk.page);
		if(action!=='Propose Citation') return;
		const doc=editor?.document;
		const folder=doc && vscode.workspace.getWorkspaceFolder(doc.uri);
		if(!editor || !doc || doc.uri.scheme!=='file'|| !doc.fileName.endsWith('.tex') || !folder || !vscode.workspace.isTrusted) {
			void vscode.window.showWarningMessage('Place the cursor in a trusted local workspace .tex file before searching.');
			return;
		}
		try {
			const at=editor.selection.active;
			const files=await vscode.workspace.findFiles(new vscode.RelativePattern(folder,'**/*.bib'),'**/{node_modules,.git,build}/**');
			const picked=await vscode.window.showQuickPick(files.map(uri=>({label:vscode.workspace.asRelativePath(uri),uri})),{title:'Choose the project bibliography for this citation'});
			if(!picked) {if(!files.length) void vscode.window.showWarningMessage('Create a project .bib file first.');return;}
			for(const uri of [picked.uri,doc.uri]) {
				const rel=path.relative(fs.realpathSync(folder.uri.fsPath),fs.realpathSync(uri.fsPath));
				if(rel.startsWith('..') || path.isAbsolute(rel)) throw Error('File outside the project');
			}
			const bib=await vscode.workspace.openTextDocument(picked.uri);
			const before=[doc.version,bib.version];
			const next=proposal(h.paper,bib.getText(),doc.getText(),doc.offsetAt(at));
			const review=(d:vscode.TextDocument,text:string)=>reviewProposal(d.fileName,text,'Citation',async()=>vscode.window.showInformationMessage('Approve this citation change? Both changes apply together and can be undone.',{modal:true},'Approve'));
			if(next.added && !await review(bib,next.bib)) return;
			if(!await review(doc,next.tex)) return;
			if(before[0]!==doc.version || before[1]!==bib.version || doc.isClosed || bib.isClosed) throw Error('Documents changed. Review again.');
			const edit=new vscode.WorkspaceEdit();
			if(next.added) edit.insert(bib.uri,bib.positionAt(bib.getText().length),next.bib.slice(bib.getText().length));
			edit.insert(doc.uri,at,next.tex.slice(doc.offsetAt(at),doc.offsetAt(at)+next.tex.length-doc.getText().length));
			if(!await vscode.workspace.applyEdit(edit)) throw Error('Editor declined citation');
		} catch(e) { void vscode.window.showWarningMessage((e as Error).message); }
	}

	/** Find passages by meaning. */
	async search(): Promise<void> {
		if (this.emptyLibrary()) {
			return;
		}
		const query = await vscode.window.showInputBox({ title: 'Search the library', prompt: 'Describe what you are looking for, e.g. "separatrix of the pendulum in the complex plane"' });
		if (!query?.trim()) {
			return;
		}
		const editor=vscode.window.activeTextEditor;
		const options=await this.options();
		if(!options) return;
		const hits = await vscode.window.withProgress({ location: { viewId: 'theoremdesk.library' } }, async () =>
			this.library.search(query, options.mode==='lexical'?undefined:await this.ai.client('embedding').catch(()=>undefined), { ...options,limit: 15 }),
		);
		const pick = await vscode.window.showQuickPick(
			hits.map((h) => ({ label: h.paper.title, description: `${pageLabel(h)} · ${[h.dense?'dense':'',h.lexical?'lexical':''].filter(Boolean).join(' + ')}`, detail: h.chunk.text.replace(/\s+/g, ' ').slice(0, 300), h })),
			{ title: `Passages about "${query}"`, matchOnDetail: true },
		);
		if (pick) {
			await this.inspect(pick.h,editor);
		}
	}

	/** Ask a question; the local agent model answers from the library, citing paper and page. */
	async ask(): Promise<void> {
		if (this.emptyLibrary()) {
			return;
		}
		const question = await vscode.window.showInputBox({ title: 'Ask the library', prompt: 'A question the papers in your library can answer' });
		if (!question?.trim()) {
			return;
		}
		try {
			const editor=vscode.window.activeTextEditor;
			const options=await this.options();
			if(!options) return;
			const answer = await vscode.window.withProgress(
				{ location: vscode.ProgressLocation.Notification, title: 'Answering from the library (local model)', cancellable: true },
				async (progress, token) => {
					const abort = new AbortController();
					token.onCancellationRequested(() => abort.abort());
					progress.report({ message: 'finding passages' });
					const embedder = options.mode==='lexical'?undefined:await this.ai.client('embedding').catch(()=>undefined);
					progress.report({ message: 'loading the agent model' });
					const chat = await this.ai.client('chat');
					progress.report({ message: 'writing the answer' });
					return askLibrary(this.library, question, embedder, chat, { ...options,signal: abort.signal });
				},
			);
			const sources=answer.sources.map(s=>'['+s.n+'] '+s.hit.paper.title+' • '+s.label+' • '+pageLabel(s.hit)+'\n'+s.hit.chunk.text);
			const doc=await vscode.workspace.openTextDocument({language:'plaintext',content:[question,answer.status+' • experimental local answer. Check claim support manually.',answer.text,...sources].join('\n\n')});
			await vscode.window.showTextDocument(doc,vscode.ViewColumn.Beside);
			if(answer.sources.length) {
				const pick=await vscode.window.showQuickPick(answer.sources.map(s=>({label:'['+s.n+'] '+s.hit.paper.title,description:pageLabel(s.hit),hit:s.hit})),{title:'Inspect evidence or propose a citation'});
				if(pick) await this.inspect(pick.hit,editor);
			}
		} catch (error) {
			if (!/abort/i.test(String(error))) {
				void vscode.window.showErrorMessage(`Couldn't answer: ${(error as Error).message}`);
			}
		}
	}
}

function pageLabel(h: SearchHit): string {
	return h.chunk.page ? `PDF • physical page ${h.chunk.page}` : h.chunk.kind ?? 'abstract';
}

function shorten(title: string, n = 50): string {
	return title.length > n ? `${title.slice(0, n - 1)}…` : title;
}
