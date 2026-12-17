import type {Chunk, LibraryPaper, SearchHit} from './library';
import {norm} from './corpus';
export interface SearchOptions {
	mode?: 'legacy'|'lexical'|'dense'|'hybrid';
	limit?:number; perPaper?:number; papers?:string[]; relative?:number;
	candidates?:number; k?:number; denseWeight?:number; lexicalWeight?:number;
	signal?:AbortSignal;
}

export function tokens(text:string) {
	return text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+(?:[./+-][\p{L}\p{N}]+|\(\d+\))*/gu) ?? [];
}

export class Index {
	private postings = new Map<string,Map<number,number>>();
	private lengths:number[]=[];
	private average=1;
	private norms:number[]=[];
	constructor(private papers:Map<string,LibraryPaper>, private chunks:Chunk[], private vectors:Float32Array[]) {}

	private async prepare(signal?:AbortSignal) {
		for(let i=this.lengths.length;i<this.chunks.length;i++) {
			if(i%512===0) {
				await new Promise<void>(resolve=>setImmediate(resolve));
				signal?.throwIfAborted();
				if (this.lengths.length!==i) continue;
			}
			if(this.lengths.length!==i) continue;
			const c=this.chunks[i], p=this.papers.get(c.paper)!;
			const words=tokens([c.page?p.title:'',...p.authors,c.text].join(' '));
			this.lengths.push(words.length);
			for(const word of words) {
				let posting=this.postings.get(word);
				if(!posting) this.postings.set(word,posting=new Map());
				posting.set(i,(posting.get(i)??0)+1);
			}
		}
		this.average=this.lengths.reduce((s,n)=>s+n,0)/this.lengths.length || 1;
	}

	async rank(question:string, q:Float32Array|undefined, options:SearchOptions):Promise<SearchHit[]> {
		const {limit=8, perPaper=3, candidates=40, k=60, mode='hybrid',signal}=options;
		const allowed=options.papers && new Set(options.papers);
		const id=question.trim().toLowerCase().replace(/^(doi:|arxiv:|https?:\/\/(?:doi\.org\/|arxiv\.org\/abs\/))/,'');
		const exact=[...this.papers.values()].filter(p=>p.doi?.toLowerCase()===id || p.arxivId?.toLowerCase()===id.replace(/v\d+$/,''));
		const accept=(i:number)=> (!allowed || allowed.has(this.chunks[i].paper)) && (!exact.length || exact.some(p=>p.key===this.chunks[i].paper));
		const lexical=new Map<number,number>(), dense=new Map<number,number>();
		if(exact.length) q=undefined;
		if(mode!=='dense' || !q) {
			await this.prepare(signal);
			for(const word of new Set(tokens(question))) {
				const posting=this.postings.get(word);
				if(!posting) continue;
				const idf=Math.log(1+(this.chunks.length-posting.size+0.5)/(posting.size+0.5));
				for(const [i,f] of posting) if(accept(i)) lexical.set(i,(lexical.get(i)??0)+idf*f*2.2/(f+1.2*(0.25+0.75*this.lengths[i]/this.average)));
			}
			if(exact.length) this.chunks.forEach((_,i)=>{if(accept(i)) lexical.set(i,1);});
		}
		if(q) {
			const length=norm(q,this.vectors[0].length);
			for(let i=0;i<this.vectors.length;i++) {
				if(i%2048===0) { await new Promise<void>(resolve=>setImmediate(resolve)); signal?.throwIfAborted(); }
				if(!accept(i)) continue;
				const v=this.vectors[i];
				let score=0;
				for(let d=0;d<v.length;d++) score+=v[d]*q[d];
				score/=length*(this.norms[i]??=norm(v,q.length));
				if(score>0) dense.set(i,score);
			}
		}
		const fused=new Map<number,SearchHit>();
		for(const [channel,scores,weight] of [['dense',dense,options.denseWeight??1],['lexical',lexical,options.lexicalWeight??1]] as const) {
			if(!weight) continue;
			const ordered=[...scores].sort((a,b)=>b[1]-a[1]||a[0]-b[0]).slice(0,candidates);
			ordered.forEach(([i,score],j)=>{
				const chunk=this.chunks[i];
				const hit:SearchHit=fused.get(i)??{chunk,paper:this.papers.get(chunk.paper)!,score:0};
				hit[channel]={rank:j+1,score};
				hit.score+=weight/(k+j+1);
				fused.set(i,hit);
			});
		}
		const hits:SearchHit[]=[];
		for(const h of [...fused.values()].sort((a,b)=>b.score-a.score)) {
			if(hits.length>=limit) break;
			const same=hits.filter(x=>x.paper.key===h.paper.key);
			if(same.length>=perPaper || hits.some(x=>x.chunk.text===h.chunk.text)) continue;
			if(same.some(x=>x.chunk.page===h.chunk.page && x.chunk.text.length>100 && h.chunk.text.length>100 &&
				(x.chunk.text.includes(h.chunk.text.slice(0,100)) || h.chunk.text.includes(x.chunk.text.slice(0,100))))) continue;
			hits.push(h);
		}
		return hits;
	}
}
