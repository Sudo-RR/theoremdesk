// Real local chat with restricted lexical evidence, no network provider.
const {findLocalAi,LlamaServer}=require('../out/llm');
const {Library}=require('../out/library');
const {askLibrary}=require('../out/rag');
const fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto');
const {corpus,queries}=require('./research_fixture');
async function main() {
 const ai=findLocalAi(path.resolve(process.argv[2]),process.platform);
 const model=ai.chat;
 model.path=path.resolve(process.argv[3],model.file);
 const digest=crypto.createHash('sha256');
 for await (const bytes of fs.createReadStream(model.path)) digest.update(bytes);
 if(digest.digest('hex')!==model.download.sha256) throw Error('Invalid pin');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'td-answer-'));
 let server;
 try {
  const lib=new Library(dir);
  const [title,page]=corpus[0];
  const paper=await lib.add({title,authors:[],year:0,url:''},[page],{embed:async t=>t.map(()=>Float32Array.of(1))});
  server=await LlamaServer.start(ai.server,'chat',model,{gpu:false,threads:4,contextTokens:4096,timeoutMs:180000});
  for(const q of [queries[0][0],'What is the measured mass of the oscillator?']){
   const now=Date.now();
   const answer=await askLibrary(lib,q,undefined,server.client(),{mode:'lexical',papers:[paper.key],signal:AbortSignal.timeout(180000)});
   console.log(JSON.stringify({backend:server.backend(),pin:model.download.sha256,q,status:answer.status,text:answer.text,ms:Date.now()-now,sources:answer.sources.length}));
  }
 }finally{server?.stop();fs.rmSync(dir,{recursive:true,force:true});}
}
main();
