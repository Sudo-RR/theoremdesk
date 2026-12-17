import * as fs from 'fs';
import * as path from 'path';
import {createHash} from 'crypto';
import type {LibraryPaper, Chunk} from './library';

export const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export interface Corpus {
	papers: LibraryPaper[];
	chunks: Chunk[];
	vectors: Float32Array[];
	dim: number;
	fingerprint: string;
}

export function norm(v: Float32Array, dim: number): number {
	let sum = 0;
	for (const x of v) sum += x*x;
	if (v.length !== dim || !Number.isFinite(sum) || sum <= 0) throw Error('Invalid embedding vector or dimension');
	return Math.sqrt(sum);
}

function validate(c: Corpus) {
	if (typeof c.fingerprint !== 'string' || !c.fingerprint || !Number.isSafeInteger(c.dim) || c.dim < 0 || c.dim > 65536 || c.chunks.length !== c.vectors.length) throw Error('Invalid library metadata');
	const counts = new Map(c.papers.map(p => [p.key, p.chunks]));
	if (counts.size !== c.papers.length || c.papers.some(p => !p.key || !Array.isArray(p.authors) || !p.title || !Number.isSafeInteger(p.chunks) || p.chunks < 1)) throw Error('Invalid papers');
	c.chunks.forEach((chunk,i) => {
		if (!counts.get(chunk.paper) || typeof chunk.text !== 'string' || (chunk.page !== undefined && (!Number.isSafeInteger(chunk.page) || chunk.page < 1))) throw Error('Invalid passage');
		counts.set(chunk.paper, counts.get(chunk.paper)! - 1);
		norm(c.vectors[i], c.dim);
	});
	if ([...counts.values()].some(Boolean)) throw Error('Missing passages');
}

function read(dir: string, generation: number): Corpus {
	const base = generation ? path.join(dir,'generation-'+generation) : dir;
	const get = (name:string) => fs.readFileSync(path.join(base,name));
	const manifest = generation ? JSON.parse(get('manifest.json').toString()) : undefined;
	function checked(name:string) {
		const bytes = get(name);
		if (generation && (manifest.generation !== generation || manifest[name] !== hash(bytes))) throw Error('Checksum mismatch');
		return bytes;
	}
	const meta = JSON.parse(checked('papers.json').toString());
	if (meta.version !== (generation ? 2 : 1)) throw Error('Unknown library version');
	const chunks: Chunk[] = checked('chunks.jsonl').toString().split('\n').filter(Boolean).map(s=>JSON.parse(s));
	const data = checked('vectors.f32');
	if (data.length !== meta.dim * chunks.length * 4) throw Error('Mismatched vector count');
	const vectors = chunks.map((_,i)=>new Float32Array(data.buffer,data.byteOffset+i*meta.dim*4,meta.dim));
	const corpus = {papers:meta.papers, dim:meta.dim, chunks, vectors, fingerprint:generation ? meta.fingerprint : 'unknown-v1'};
	validate(corpus);
	if (!generation) {
		for (const p of corpus.papers) {
			const parts = chunks.filter(c=>c.paper===p.key);
			p.revisionId = hash(JSON.stringify(parts));
			parts.forEach((c,i)=>Object.assign(c,{id:hash(p.revisionId+':'+i),revisionId:p.revisionId,
				kind:c.page?'pdf':'abstract',extractionVersion:'legacy-v1'}));
		}
	}
	return corpus;
}

export function recover(dir:string) {
	const names = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
	const ids = names.filter(n=>/^generation-[1-9]\d*$/.test(n)).map(n=>Number(n.slice(11))).sort((a,b)=>b-a);
	const head = ids[0] ?? 0;
	if (names.includes('papers.json')) ids.push(0);
	for (const id of ids) {
		try { return {head, id, corpus:read(dir,id)}; } catch { /* try previous immutable snapshot */ }
	}
	return {head, id:0, damaged:ids.length > 0};
}

// A non-empty directory can never be replaced by rename. Competing writers
// stage privately and only one can claim the next generation number.
export function commit(dir:string, head:number, c: Corpus) {
	validate(c);
	fs.mkdirSync(dir,{recursive:true});
	const stage = fs.mkdtempSync(path.join(dir,'.index-'));
	const generation = head+1;
	const manifest: Record<string,number|string> = {generation};
	function put(name:string, bytes: Buffer) {
		const fd = fs.openSync(path.join(stage,name),'wx');
		try { fs.writeFileSync(fd,bytes); fs.fsyncSync(fd); } finally {fs.closeSync(fd);}
		manifest[name] = hash(bytes);
	}
	try {
		const flat = new Float32Array(c.dim*c.vectors.length);
		c.vectors.forEach((v,i)=>flat.set(v,i*c.dim));
		put('vectors.f32',Buffer.from(flat.buffer));
		put('chunks.jsonl',Buffer.from(c.chunks.map(v=>JSON.stringify(v)).join('\n')));
		put('papers.json',Buffer.from(JSON.stringify({version:2,dim:c.dim,fingerprint:c.fingerprint,papers:c.papers})));
		put('manifest.json',Buffer.from(JSON.stringify(manifest)));
		try { fs.renameSync(stage,path.join(dir,'generation-'+generation)); }
		catch { throw Error('Library commit failed or another window changed it. Reload and retry.'); }
	} finally { fs.rmSync(stage,{recursive:true,force:true}); }
}
