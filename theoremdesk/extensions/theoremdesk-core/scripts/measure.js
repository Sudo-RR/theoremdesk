const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {Library}=require('../out/library');
const {findLocalAi,LlamaServer,embeddingQuery}=require('../out/llm');
const {corpus,queries,split}=require('./research_fixture');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const percentile=(a,p)=>a.slice().sort((a,b)=>a-b)[Math.ceil(p*a.length)-1];
async function main(){
 const ai=findLocalAi(path.resolve(process.argv[2]),process.platform);
 const model=ai.embedding;
 model.path=path.resolve(process.argv[3],model.file);
 if(hash(fs.readFileSync(model.path))!==model.download.sha256) throw Error('Bad embedding pin');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'td-corpus-'));
 let server;
 try {
  server=await LlamaServer.start(ai.server,'embedding',model,{gpu:false,threads:4});
  const client=server.client(), lib=new Library(dir), start=Date.now();
  for(const [i,[title,page]] of corpus.entries()) await lib.add({title,authors:[],year:0,url:'',doi:'fixture/'+i},[page],client);
  const ingestMs=Date.now()-start;
  const cache=new Map();
  const texts=queries.map(([q])=>embeddingQuery(q));
  for(let i=0;i<texts.length;i+=8){
   const batch=texts.slice(i,i+8), vec=await client.embed(batch);
   batch.forEach((t,j)=>cache.set(t,vec[j]));
  }
  const cached={fingerprint:client.fingerprint,embed:async ([q])=>[cache.get(q)]};
  const receipt={fixture:hash(JSON.stringify([corpus,queries])),model:client.fingerprint,backend:server.backend(),ingestMs,
   node:process.version,platform:process.platform,cpu:os.cpus()[0].model,settings:{limit:10,k:60,candidates:40,perPaper:3},modes:{}};
  for(const mode of ['legacy','lexical','dense','hybrid']){
   const rows=[],times=[];
   for(const [id,[q,gold]] of queries.entries()){
    const now=performance.now(),hits=await lib.search(q,cached,{mode,limit:10});
    times.push(performance.now()-now);
    const ordered=hits.map(h=>[h.paper.doi,h.chunk.page??'metadata']);
    const rank=gold===null?null:ordered.findIndex(([doi,page])=>doi==='fixture/'+gold&&page===1)+1;
    rows.push({id,split:split(id),rank,checksum:hash(JSON.stringify(ordered))});
   }
   const summary={};
   for(const set of ['dev','held']){
    const answerable=rows.filter(r=>r.split===set&&r.rank!==null);
    const mean=f=>answerable.reduce((s,r)=>s+f(r.rank),0)/answerable.length;
    summary[set]={mrr:mean(n=>n?1/n:0),recall:mean(n=>+!!n),ndcg:mean(n=>n?1/Math.log2(n+1):0)};
   }
   receipt.modes[mode]={summary,cold:times.shift(),p50:percentile(times,.5),p95:percentile(times,.95),rows};
  }
  receipt.rss=process.memoryUsage().rss;
  console.log(JSON.stringify(receipt,null,2));
 }finally{server?.stop();fs.rmSync(dir,{recursive:true,force:true});}
}
main();
