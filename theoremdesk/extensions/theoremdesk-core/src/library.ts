// The literature database: papers' full text (or abstract), split into
// passages, embedded with the local embedding model, and searched by
// meaning. It lives on the user's machine, in TheoremDesk's data folder,
// and is shared by every project. Free of the `vscode` API so it can be
// tested with plain Node.
//
// See corpus.ts for atomic generation storage.
import { Index, SearchOptions } from './retrieval';
import { commit, recover, hash, norm, Corpus } from './corpus';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { displayName, Paper } from './literature';
import { embeddingQuery } from './llm';

export interface Embedder {
	fingerprint?: string;
	model?: string;
	embed(texts: string[], signal?: AbortSignal): Promise<Float32Array[]>;
}

export interface LibraryPaper {
	revisionId?: string;
	version?: string;
	sourceHash?: string;
	rawFile?: string;
	key: string;
	title: string;
	authors: string[];
	year: number;
	arxivId?: string;
	doi?: string;
	journal?: string;
	texkey?: string;
	url: string;
	/** Where the text came from. */
	text: 'pdf' | 'abstract';
	pages: number;
	chunks: number;
	added: string;
	/** A local PDF this paper was read from. */
	file?: string;
}

export interface Chunk {
	id?: string;
	revisionId?: string;
	kind?: 'pdf' | 'abstract' | 'metadata';
	extractionVersion?: string;
	paper: string;
	/** 1-based page, for PDFs. */
	page?: number;
	text: string;
}

export interface SearchHit {
	dense?: {rank:number;score:number};
	lexical?: {rank:number;score:number};
	paper: LibraryPaper;
	chunk: Chunk;
	score: number;
}

/** A stable key: arXiv ID, else DOI, else a file or title. */
export function paperKey(p: { arxivId?: string; doi?: string; title?: string; file?: string }): string {
	if (p.arxivId) {
		return `arxiv:${p.arxivId}`;
	}
	if (p.doi) {
		return `doi:${p.doi.toLowerCase()}`;
	}
	if (p.file && fs.existsSync(p.file)) {
		checkPdf(p.file);
		return 'sha256:'+hash(fs.readFileSync(p.file));
	}
	if (p.file) {
		return `file:${path.basename(p.file).toLowerCase()}`;
	}
	return `title:${(p.title ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`;
}

/** Tidy extracted PDF text: ligatures, hyphenation at line ends, spacing. */
export function cleanText(text: string): string {
	return text
		.normalize('NFKC') // ﬁ -> fi
		.replace(/(\w)-\n(\w)/g, '$1$2')
		.replace(/[ \t]+/g, ' ')
		.replace(/ *\n */g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/**
 * Split pages into passages of about `size` characters, breaking at
 * paragraph or sentence ends, overlapping by `overlap` so an idea split
 * across a boundary is still found.
 */
export function chunkPages(pages: string[], size = 1200, overlap = 200): { page: number; text: string }[] {
	if (!Number.isInteger(size) || size<40 || !Number.isInteger(overlap) || overlap<0 || overlap>=size*0.6) throw Error('Invalid passage limits');
	const out: { page: number; text: string }[] = [];
	pages.forEach((raw, i) => {
		const text = cleanText(raw);
		let start = 0;
		while (start < text.length) {
			let end = Math.min(text.length, start + size);
			if (end < text.length) {
				const window = text.slice(start + Math.floor(size * 0.6), end);
				const breakAt = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('. '), window.lastIndexOf('\n'));
				if (breakAt > 0) {
					end = start + Math.floor(size * 0.6) + breakAt + 1;
				}
			}
			const passage = text.slice(start, end).trim();
			if (passage.replace(/\s/g, '').length >= 40 || (start > 0 && end === text.length) || /\(\d+(?:\.\d+)*\)/.test(passage)) {
				out.push({ page: i + 1, text: passage });
			}
			if (end >= text.length) {
				break;
			}
			start = Math.max(end - overlap, start + 1);
		}
	});
	return out;
}

/** The text of a PDF, page by page, using the bundled Python and pypdf. */
export function pdfPages(python: string, script: string, pdf: string, signal?:AbortSignal): Promise<string[]> {
	return new Promise((resolve, reject) => {
		checkPdf(pdf);
		execFile(python, ['-I', script, pdf], { signal, maxBuffer: 256 * 1024 * 1024, windowsHide: true, timeout: 120_000 }, (error, stdout, stderr) => {
			if (error) {
				reject(new Error(stderr.trim() || error.message));
				return;
			}
			try {
				resolve((JSON.parse(stdout) as { pages: string[] }).pages);
			} catch (e) {
				reject(new Error(`couldn't read pdf_text.py's output: ${(e as Error).message}`));
			}
		});
	});
}

/** Where a paper's PDF can be fetched freely: arXiv, or an open-access link. */
export function pdfUrl(paper: Paper): string | undefined {
	if (paper.arxivId) {
		const version=paper.version && /^v\d+$/.test(paper.version) && !/v\d+$/.test(paper.arxivId)?paper.version:'';
		return `https://arxiv.org/pdf/${paper.arxivId}${version}`;
	}
	return paper.pdfUrl;
}

const MAX_PDF = 64 * 1024 * 1024;
export function checkPdf(file:string) {
	const stat = fs.lstatSync(file);
	if (!stat.isFile() || stat.size > MAX_PDF) throw Error('Select a regular PDF up to 64 MiB');
	const fd = fs.openSync(file,'r');
	const prefix = Buffer.alloc(5);
	try {fs.readSync(fd,prefix,0,5,0);} finally {fs.closeSync(fd);}
	if (prefix.toString() !== '%PDF-') throw Error('Invalid PDF signature');
}

export async function downloadPdf(url: string, fetchImpl: typeof fetch = fetch, signal?:AbortSignal): Promise<string> {
	const u = new URL(url);
	if (u.protocol !== 'https:' || u.username || u.password || u.port || !['arxiv.org','www.arxiv.org','export.arxiv.org','link.springer.com','journals.aps.org','www.nature.com'].includes(u.hostname) && !(fetchImpl!==fetch && u.hostname==='x.test')) throw Error('Use a local copy for this PDF host');
	const response = await fetchImpl(url, { signal:signal ? AbortSignal.any([signal,AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),redirect:'error', headers: { 'User-Agent': 'TheoremDesk (literature search)' } });
	if (!response.ok) {
		throw new Error(`${new URL(url).host} answered ${response.status}`);
	}
	if (!response.body || Number(response.headers.get('content-length'))>MAX_PDF) throw Error('Missing or oversized PDF');
	const blocks:Uint8Array[] = [];
	let length=0;
	const reader=response.body.getReader();
	while (true) {
		const {done,value}=await reader.read();
		if (done) break;
		if ((length+=value.length)>MAX_PDF) {await reader.cancel(); throw Error('Oversized PDF');}
		blocks.push(value);
	}
	const bytes = Buffer.concat(blocks);
	if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') {
		throw new Error(`${url} isn't a PDF`);
	}
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-pdf-'));
	const file = path.join(dir, 'paper.pdf');
	fs.writeFileSync(file, bytes);
	return file;
}

const BATCH = 16;
function fingerprint(e: Embedder) {
	return [e.fingerprint ?? e.model ?? 'test', 'cosine-v1', embeddingQuery(''), 'title-body-v1'].join('|');
}
function input(c: Chunk, title:string) { return c.page ? title+'\n'+c.text : c.text; }
export function retain(dir:string, data:Buffer, ext: 'pdf'|'json') {
	const root = path.join(dir,'sources');
	fs.mkdirSync(root,{recursive:true});
	if (!fs.lstatSync(root).isDirectory()) throw Error('Unsafe library source directory');
	const digest = hash(data);
	const target = path.join(root, digest+'.'+ext);
	if (!fs.existsSync(target)) {
		const stage = fs.mkdtempSync(path.join(root,'.tmp-'));
		try {
			fs.writeFileSync(path.join(stage,'data'),data);
			// Publish without replacing a file another host may already be reading.
			try {
				fs.linkSync(path.join(stage,'data'),target);
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
			}
		} finally { fs.rmSync(stage,{recursive:true,force:true}); }
	}
	if (!fs.lstatSync(target).isFile() || hash(fs.readFileSync(target)) !== digest) throw Error('Source checksum mismatch');
	return target;
}

export class Library {
	private papers = new Map<string, LibraryPaper>();
	private chunks: Chunk[] = [];
	private vectors: Float32Array[] = [];
	private dim = 0;

	constructor(readonly dir: string) {
		this.load();
	}

	private index?:Index;
	private head = 0;
	private fingerprint = '';
	get modelFingerprint() { return this.fingerprint; }
	warning?: string;

	private load() {
		const state = recover(this.dir);
		this.head = state.head;
		this.warning = state.damaged ? 'Library damaged. Originals preserved. Restore a valid backup before indexing.' :
			state.id !== state.head ? 'Recovered an earlier library generation.' : undefined;
		if (state.corpus) this.install(state.corpus);
	}

	private install(c: Corpus) {
		this.index=undefined;
		this.papers = new Map(c.papers.map(p=>[p.key,p]));
		this.chunks = c.chunks;
		this.vectors = c.vectors;
		this.dim = c.dim;
		this.fingerprint = c.fingerprint;
	}

	private save(c:Corpus, expected=this.head) {
		if ((this.warning && !this.papers.size) || expected !== this.head) throw Error('Library unavailable or changed. Reload and retry.');
		try {commit(this.dir,expected,c);} catch (e) {this.load(); throw e;}
		this.head++;
		this.install(c);
		this.warning = undefined;
	}

	async rebuild(embedder:Embedder, signal?:AbortSignal) {
		const expected = this.head;
		const vectors:Float32Array[] = [];
		for (let i=0;i<this.chunks.length;i+=BATCH) {
			signal?.throwIfAborted();
			const batch = this.chunks.slice(i,i+BATCH).map(c=>input(c,this.papers.get(c.paper)!.title));
			vectors.push(...await embedder.embed(batch,signal));
		}
		signal?.throwIfAborted();
		this.save({papers:this.list(),chunks:this.chunks,vectors,dim:vectors[0]?.length??0,fingerprint:fingerprint(embedder)},expected);
	}

	list(): LibraryPaper[] {
		return [...this.papers.values()].sort((a, b) => b.added.localeCompare(a.added));
	}

	get(key: string): LibraryPaper | undefined {
		return this.papers.get(key);
	}

	has(paper: { arxivId?: string; doi?: string; title?: string; file?: string }): boolean {
		return this.papers.has(paperKey(paper)) || this.list().some(p=>!!paper.doi && p.doi===paper.doi.toLowerCase() || !!paper.arxivId && p.arxivId===paper.arxivId);
	}

	get size(): { papers: number; passages: number } {
		return { papers: this.papers.size, passages: this.chunks.length };
	}

	/**
	 * Add a paper with its text: pages of a PDF, or else its abstract.
	 * Replaces an earlier copy. Embeds every passage before saving, so a
	 * failure leaves the library as it was.
	 */
	async add(
		paper: Pick<Paper, 'title' | 'authors' | 'year' | 'url'> & Partial<Paper> & { file?: string },
		pages: string[] | undefined,
		embedder: Embedder,
		onProgress: (done: number, total: number) => void = () => undefined,
		signal?: AbortSignal,
	): Promise<LibraryPaper> {
		const expected = this.head;
		const fp = fingerprint(embedder);
		if (this.chunks.length && this.fingerprint !== fp) throw Error('The embedding model changed or is unknown. Run Rebuild Library Embeddings.');
		signal?.throwIfAborted();
		if (paper.file) checkPdf(paper.file);
		const sourceHash = paper.file ? hash(fs.readFileSync(paper.file)) : hash(JSON.stringify(pages ?? paper.abstract ?? ''));
		const doi = paper.doi?.trim().toLowerCase().replace(/^https?:\/\/doi\.org\//,'');
		const arxivId = paper.arxivId?.replace(/v\d+$/,'');
		const existing = this.list().find(p=>(doi && p.doi===doi) || (arxivId && p.arxivId===arxivId));
		const key = existing?.key ?? (doi || arxivId ? paperKey({doi,arxivId}) : 'sha256:'+sourceHash);
		const revisionId = hash(JSON.stringify([key,sourceHash,paper.title,paper.authors,paper.year,paper.abstract,paper.version]));
		const rawFile = retain(this.dir,Buffer.from(JSON.stringify({pages,abstract:paper.abstract})),'json');
		const header = `${paper.title}\n${paper.authors.map(displayName).join(', ')} (${paper.year || 'n.d.'})`;
		const passages = pages && pages.some((p) => p.trim()) ? chunkPages(pages) : [];
		if (!passages.length && !paper.abstract?.trim()) throw Error('No readable text. Scanned PDFs require OCR or an abstract.');
		const text: 'pdf' | 'abstract' = passages.length > 0 ? 'pdf' : 'abstract';
		// Always index the title and abstract as their own passage.
		const chunks: Chunk[] = [
			{ paper: key, text: `${header}\n\n${paper.abstract ?? ''}`.trim() },
			...passages.map((p) => ({ paper: key, page: p.page, text: p.text })),
		];
		chunks.forEach((c,i)=>Object.assign(c,{revisionId,id:hash(revisionId+':'+i+':'+c.text),kind:c.page?'pdf':paper.abstract?'abstract':'metadata',extractionVersion:'page-window-v2'}));
		const cache = new Map(this.chunks.map((c,i)=>[input(c,this.papers.get(c.paper)!.title),this.vectors[i]]));
		const texts = chunks.map(c=>input(c,paper.title));
		const missing = [...new Set(texts.filter(t=>!cache.has(t)))];
		for (let i = 0; i < missing.length; i += BATCH) {
			signal?.throwIfAborted();
			const batch = missing.slice(i,i+BATCH);
			const result = await embedder.embed(batch,signal);
			if (result.length !== batch.length) throw Error('Unexpected embedding count');
			batch.forEach((t,j)=>cache.set(t,result[j]));
			onProgress(Math.min(i+BATCH,missing.length),missing.length);
		}
		signal?.throwIfAborted();
		const vectors = texts.map(t=>cache.get(t)!);
		if (vectors.length !== chunks.length || vectors.some((v) => v.length !== vectors[0].length)) {
			throw new Error('the embedding model returned the wrong number of vectors');
		}
		if (this.dim && vectors[0].length !== this.dim) {
			throw new Error(`the embedding model changed (${vectors[0].length} dimensions, the library has ${this.dim}); rebuild the library`);
		}
		const entry: LibraryPaper = {
			sourceHash, revisionId, rawFile, version:paper.version,
			key,
			title: paper.title,
			authors: paper.authors,
			year: paper.year,
			arxivId: arxivId ?? existing?.arxivId,
			doi: doi ?? existing?.doi,
			journal: paper.journal,
			texkey: paper.texkey,
			url: paper.url,
			text,
			pages: pages?.length ?? 0,
			chunks: chunks.length,
			added: new Date().toISOString(),
			file: paper.file,
		};
		const rest = this.without(key);
		this.save({papers:[...rest.papers,entry],chunks:rest.chunks.concat(chunks),vectors:rest.vectors.concat(vectors),dim:vectors[0].length,fingerprint:fp},expected);
		return entry;
	}

	private without(key:string): Corpus {
		return {papers:this.list().filter(p=>p.key!==key), chunks:this.chunks.filter(c=>c.paper!==key),
			vectors:this.vectors.filter((_,i)=>this.chunks[i].paper!==key), dim:this.dim, fingerprint:this.fingerprint};
	}

	remove(key:string) {
		if (!this.papers.has(key)) return false;
		this.save(this.without(key));
		return true;
	}

	/**
	 * The passages closest in meaning to the question, at most `perPaper`
	 * from any one paper so a single long paper doesn't crowd out the rest.
	 */
	async search(question: string, embedder: Embedder | undefined, options: SearchOptions = {}): Promise<SearchHit[]> {
		if ((options.limit??8)<=0 || !this.chunks.length || !question.trim() || options.papers?.length===0) return [];
		const mode=options.mode ?? 'legacy';
		const index=this.index??=new Index(this.papers,this.chunks,this.vectors);
		let q:Float32Array|undefined;
		if (mode!=='lexical' && embedder && this.fingerprint===fingerprint(embedder)) {
			try { [q]=await embedder.embed([embeddingQuery(question)],options.signal); }
			catch(e) { if(options.mode==='legacy' || options.mode==='dense') throw e; }
		}
		options.signal?.throwIfAborted();
		if(!q && (options.mode==='legacy'||options.mode==='dense')) throw Error('Rebuild Library Embeddings');
		const identifier=/^(?:arxiv:|doi:|https?:\/\/|10\.\d{4,9}\/|\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})/i.test(question.trim());
		if(mode!=='legacy' || !q || identifier) return index.rank(question,q,options);
		if (this.index!==index) throw Error('Library changed during search. Retry.');
		norm(q,this.dim);
		const allowed = options.papers ? new Set(options.papers) : undefined;
		const scored: { i: number; score: number }[] = [];
		for (let i = 0; i < this.vectors.length; i++) {
			if (i && i%4096===0) {
				await new Promise<void>(resolve=>setImmediate(resolve));
				options.signal?.throwIfAborted();
				if (this.index!==index) throw Error('Library changed during search. Retry.');
			}
			if (allowed && !allowed.has(this.chunks[i].paper)) {
				continue;
			}
			const v = this.vectors[i];
			let s = 0;
			for (let d = 0; d < v.length; d++) {
				s += v[d] * q[d];
			}
			scored.push({ i, score: s });
		}
		scored.sort((a, b) => b.score - a.score);
		const perPaper = new Map<string, number>();
		const hits: SearchHit[] = [];
		// Passages far less relevant than the best one only distract the answer.
		const floor = (scored[0]?.score ?? 0) * (options.relative ?? 0.6);
		for (const { i, score } of scored) {
			if (score < floor) {
				break;
			}
			const chunk = this.chunks[i];
			const n = perPaper.get(chunk.paper) ?? 0;
			if (n >= (options.perPaper ?? 3)) {
				continue;
			}
			perPaper.set(chunk.paper, n + 1);
			hits.push({ paper: this.papers.get(chunk.paper)!, chunk, score, dense:{score,rank:hits.length+1} });
			if (hits.length >= (options.limit ?? 8)) {
				break;
			}
		}
		return hits;
	}
}

/** How to cite a hit in an answer: [Bender 2007, p. 3]. */
export function citeLabel(hit: SearchHit): string {
	const first = hit.paper.authors[0] ? displayName(hit.paper.authors[0]).split(/\s+/).pop() : hit.paper.title.split(/\s+/)[0];
	return `${first}${hit.paper.authors.length > 1 ? ' et al.' : ''} ${hit.paper.year || ''}${hit.chunk.page ? `, p. ${hit.chunk.page}` : ''}`.trim();
}
