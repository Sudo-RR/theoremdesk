// Fixed page excerpts (not full-document indexing). Cache must be populated explicitly.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const load=name=>require('../extensions/theoremdesk-core/out/'+name);
const {Library}=load('library');
const {findLocalAi,LlamaServer,embeddingQuery}=load('llm');
const manifest=require('./papers.json');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const percentile=(a,p)=>a.slice().sort((a,b)=>a-b)[Math.ceil(p*a.length)-1];
const [tools,models,cache,python]=process.argv.slice(2,6).map(p=>path.resolve(p));
async function main(){
 if(process.env.GITHUB_ACTIONS) throw Error('Real inference is opt-in local only');
 const ai=findLocalAi(tools,process.platform),model=ai.embedding;
 model.path=path.join(models,model.file);
 if(hash(fs.readFileSync(model.path))!==model.download.sha256) throw Error('Bad pin');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'td-eval-'));
 let server;
 try {
  const inputs=manifest.papers.map(record=>{
   const snippets=JSON.parse(execFileSync(python,['-I',path.join(__dirname,'paper_pages.py'),JSON.stringify(record),cache],{timeout:90000,windowsHide:true}));
   const pages=Array(record.evidence.at(-1).page).fill('');
   record.evidence.forEach(({page},i)=>pages[page-1]=snippets[i]);
   return {record,pages};
  });
  server=await LlamaServer.start(ai.server,'embedding',model,{gpu:false,threads:4});
  const client=server.client(),lib=new Library(dir),start=Date.now();
  for(const {record:r,pages} of inputs) {
   await lib.add({title:r.label,authors:[],year:0,url:r.url,arxivId:r.id},pages,client);
   console.error('Indexed',r.id);
  }
  const receipt={version:1,manifest:hash(JSON.stringify(manifest)),model:client.fingerprint,llama:ai.llamaVersion,backend:server.backend(),platform:process.platform,
   cpu:os.cpus()[0].model,ingestMs:Date.now()-start,size:lib.size,settings:{limit:10,perPaper:3,k:60,candidates:40},modes:{}};
  const index=path.join(dir,'generation-'+lib.size.papers);
  receipt.indexBytes=fs.readdirSync(index).reduce((s,k)=>s+fs.statSync(path.join(index,k)).size,0);
  receipt.index=hash(fs.readFileSync(path.join(index,'chunks.jsonl')));
  const unchanged=Date.now();
  for(const {record:r,pages} of inputs) {
   await lib.add({title:r.label,authors:[],year:0,url:r.url,arxivId:r.id},pages,{fingerprint:client.fingerprint,embed:()=>{throw Error('Unexpected re-embedding')}});
  }
  receipt.unchangedReindexMs=Date.now()-unchanged;
  const vectors=new Map(),queries=manifest.questions.map(row=>embeddingQuery(row.question));
  for(let i=0;i<queries.length;i+=8){
   const batch=queries.slice(i,i+8),v=await client.embed(batch);
   batch.forEach((q,j)=>vectors.set(q,v[j]));
  }
  const cached={fingerprint:client.fingerprint,embed:async ([q])=>[vectors.get(q)]};
  for(const mode of ['legacy','lexical','dense','hybrid']){
   const rows= [],times=[];
   for(const {id,question,split,gold} of manifest.questions) {
    const t=performance.now(),hits=await lib.search(question,cached,{mode,limit:10});
    times.push(performance.now()-t);
    const ordered=hits.map(h=>h.paper.arxivId+'#'+(h.chunk.page??'metadata'));
    const ranks=gold.map(key=>ordered.indexOf(key)+1).filter(Boolean).sort((a,b)=>a-b);
    rows.push({id,split,ranks,total:gold.length,checksum:hash(JSON.stringify(ordered))});
   }
   const summary={};
   for(const group of ['development','held-out']){
    const positives=rows.filter(r=>r.split===group&&r.total);
    const mean=f=>positives.reduce((s,r)=>s+f(r),0)/positives.length;
    const dcg=a=>a.reduce((s,n)=>s+1/Math.log2(n+1),0);
    summary[group]={n:positives.length,mrr:mean(r=>r.ranks.length?1/r.ranks[0]:0),hit:mean(r=>+!!r.ranks.length),
     recall:mean(r=>r.ranks.length/r.total),ndcg:mean(r=>dcg(r.ranks)/dcg(Array.from({length:r.total},(_,i)=>i+1)))};
   }
   console.error(mode,summary);
   receipt.modes[mode]={summary,cold:times.shift(),p50:percentile(times,.5),p95:percentile(times,.95),rows};
  }
  receipt.rss=process.memoryUsage().rss;
  if(process.argv.includes('--answers')) {
   server.stop();
   const chat=ai.chat;
   chat.path=path.join(models,chat.file);
   const digest=crypto.createHash('sha256');
   for await(const chunk of fs.createReadStream(chat.path)) digest.update(chunk);
   if(digest.digest('hex')!==chat.download.sha256) throw Error('Invalid chat pin');
   server=await LlamaServer.start(ai.server,'chat',chat,{gpu:false,threads:4,contextTokens:8192,timeoutMs:180000});
   receipt.chat={pin:chat.download.sha256,backend:server.backend(),mode:'default',limit:3,maxTokens:128,timeoutMs:90000,answers:[]};
   const {askLibrary}=load('rag');
   for(const {id,question,gold} of manifest.questions.filter(q=>!q.gold.length || [6,9,16,19,28,39,47,50].includes(q.id))) {
    const now=Date.now();
    const client=server.client();
    const chat={local:true,model:client.model,chat:(messages,options)=>client.chat(messages,{...options,maxTokens:receipt.chat.maxTokens})};
    let response;
    try {
     response=await askLibrary(lib,question,cached,chat,{limit:receipt.chat.limit,signal:AbortSignal.timeout(receipt.chat.timeoutMs)});
    } catch(error) {
     receipt.chat.answers.push({id,ms:Date.now()-now,status:'error',error:error.name});
     console.error('Chat',id,error.name);
     process.exitCode=1;
     continue;
    }
    const cited=[...new Set(response.claims.flatMap(c=>c.sources))];
    const keys=response.sources.map(s=>s.hit.paper.arxivId+'#'+s.hit.chunk.page);
    const row={id,ms:Date.now()-now,status:response.status,keys,cited,invalid:response.invalidCitations,
     citedGold:cited.filter(n=>gold.includes(keys[n-1])).length,answerHash:hash(response.text)};
    receipt.chat.answers.push(row);
    console.error('Chat',id,row.status,row.ms);
    if(process.env.TD_LOCAL_REVIEW) {
     const local={id,question,response:response.text,keys,excerpts:response.sources.map(s=>s.hit.chunk.text)};
     fs.appendFileSync(process.env.TD_LOCAL_REVIEW,JSON.stringify(local)+'\n',{mode:0o600});
    }
   }
  }
  console.log(JSON.stringify(receipt,null,2));
 }finally{server?.stop();fs.rmSync(dir,{recursive:true,force:true});}
}
main();
