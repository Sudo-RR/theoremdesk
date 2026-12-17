// Local, isolated real PDF -> embeddings -> cited response -> proposal -> TeX.
// Generates its own test note. No user projects, browser, or API provider.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
if (process.env.GITHUB_ACTIONS) throw Error('Run on an isolated local machine only');
const resources = path.resolve(process.argv[2]);
const models = path.resolve(process.argv[3]);
const core = process.argv[4] ? path.resolve(process.argv[4]) : path.join(resources,'app/extensions/theoremdesk.theoremdesk-core');
const load = name => require(path.join(core,'out',name));
const {Library, pdfPages} = load('library');
const {findLocalAi,LlamaServer} = load('llm');
const {proposal} = load('evidence');
const {askLibrary} = load('rag');
const {createAgentTools} = load('agentTools');

async function main() {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'research β '));
 const file=name=>path.join(root,name);
 const tools=load('tools').findBundledTools(path.join(resources,'app'),process.platform,{
  exists:fs.existsSync,readFile:f=>fs.readFileSync(f,'utf8'),listDir:fs.readdirSync
 });
 const ai=findLocalAi(tools.root,process.platform);
 const receipt={syntheticDocument:true,realInference:true,steps:[]};
 async function infer(kind,run){
  const model=ai[kind];
  model.path=path.join(models,model.file);
  const hash=crypto.createHash('sha256');
  for await(const block of fs.createReadStream(model.path)) hash.update(block);
  assert.equal(hash.digest('hex'),model.download.sha256);
  const start=Date.now();
  const server=await LlamaServer.start(ai.server,kind,model,{gpu:process.env.TD_METAL==='1',threads:4,contextTokens:4096,timeoutMs:180000});
  try {
   await run(server.client());
   receipt.steps.push({kind,pin:model.download.sha256,backend:server.backend(),ms:Date.now()-start});
  } finally { server.stop(); }
 }
 try {
  const compiler=createAgentTools({root,texBin:tools.texBin,python:tools.python,sources:[]}).find(t=>t.name==='compile_latex');
  const compile=async name=>compiler.run({path:name+'.tex'},AbortSignal.timeout(120000));
  const write=(name,text)=>fs.writeFileSync(file(name),text);
  const article=body=>'\\documentclass{article}\n\\begin{document}\n'+body+'\n\\end{document}\n';
  write('note.tex',article('The ground state of the harmonic oscillator has Gaussian position amplitude.'));
  assert.match(await compile('note'),/^Compiled/);
  const pages=await pdfPages(tools.python,path.join(core,'scripts/pdf_text.py'),file('note.pdf'));
  assert.match(pages[0],/Gaussian/);
  const lib=new Library(file('library'));
  const question='What is the shape of the ground state amplitude of the harmonic oscillator?';
  let entry,query;
  await infer('embedding',async client=>{
   entry=await lib.add({title:'Test oscillator',authors:['Author, A'],year:2026,doi:'10.0000/synthetic',url:'',file:file('note.pdf')},pages,client);
   const [v]=await client.embed([load('llm').embeddingQuery(question)]);
   assert.ok(v.length && v.every(Number.isFinite) && v.some(x=>x!==0));
   receipt.dimension=v.length;
   query={fingerprint:client.fingerprint,embed:async()=>[v]};
  });
  const reopened=new Library(file('library'));
  await infer('chat',async client=>{
   const answer=await askLibrary(reopened,question,query,client,{papers:[entry.key],signal:AbortSignal.timeout(180000)});
   assert.equal(answer.status,'cited');
   assert.match(answer.text,/Gaussian/i);
   assert.equal(answer.sources[0].hit.chunk.page,1);
   receipt.citedPage=1;
  });
  const tex=article('See here.\\bibliographystyle{plain}\\bibliography{refs}');
  const edit=proposal(entry,'',tex,tex.indexOf('here'));
  write('paper.tex',edit.tex);
  write('refs.bib',edit.bib);
  const result=await compile('paper');
  assert.match(result,/^Compiled/);
  assert.doesNotMatch(result,/undefined/i);
  const previous=fs.readFileSync(file('paper.pdf'));
  write('paper.tex',article('\\unknowncommand'));
  assert.doesNotMatch(await compile('paper'),/^Compiled/);
  assert.ok(previous.equals(fs.readFileSync(file('paper.pdf'))));
  receipt.bibliographyAndRecovery=true;
  console.log(JSON.stringify(receipt));
 } finally {fs.rmSync(root,{recursive:true,force:true});}
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
