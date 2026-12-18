const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawn} = require('node:child_process');
const {Library, checkPdf, downloadPdf} = require('../out/library');
const model = {fingerprint:'fixture',embed:async texts => texts.map(()=>Float32Array.of(1,0))};
const paper = {title:'Example',authors:[],year:2026,url:'',abstract:'This is the original test abstract.',doi:'10.1000/EXAMPLE'};

function directory(t) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'td-corpus-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return dir;
}

test('independent extension hosts cannot publish mixed or lost updates',async t=>{
 const dir=directory(t);
 const childCode=[
  "const {Library}=require(process.argv[1]);",
  "const lib=new Library(process.argv[2]);",
  "process.send('ready');",
  "process.once('message',async ({paper})=>{",
  " try { await lib.add(paper,undefined,{embed:async()=>[Float32Array.of(1)]}); process.send('saved'); }",
  " catch(e) { process.send(e.message); }",
  " finally {process.disconnect();}",
  "});"
 ].join('\n');
 const writers=['first','second'].map(name=>{
  const child=spawn(process.execPath,['-e',childCode,require.resolve('../out/library'),dir],
   {stdio:['ignore','ignore','inherit','ipc'],windowsHide:true});
  t.after(()=>{if(child.connected)child.kill();});
  const next=()=>require('node:events').once(child,'message',{signal:AbortSignal.timeout(15000)}).then(([v])=>v);
  return {name,child,next,ready:next()};
 });
 await Promise.all(writers.map(w=>w.ready));
 const outcomes=await Promise.all(writers.map(w=>{
  const answer=w.next();
  w.child.send({paper:{...paper,doi:'10.1000/'+w.name}});
  return answer;
 }));
 assert.equal(outcomes.filter(x=>x==='saved').length,1);
 assert.ok(outcomes.some(x=>x.includes('another window')),JSON.stringify(outcomes));
 const read=new Library(dir);
 assert.equal(read.list()[0].doi,'10.1000/'+writers[outcomes.indexOf('saved')].name);
 assert.equal(read.size.passages,1);
 assert.equal(read.warning,undefined);
});

test('disk write failure leaves both current reader and new reader on previous revision',async t=>{
 const dir=directory(t);
 const lib=new Library(dir);
 const entry=await lib.add(paper,undefined,model);
 const write=fs.writeFileSync;
 try {
  fs.writeFileSync=function(file,...args){
   if(typeof file==='number') throw Error('simulated disk full');
   return write.call(this,file,...args);
  };
  await assert.rejects(lib.add({...paper,abstract:'Updated abstract.'},undefined,model),/disk full/);
 } finally {fs.writeFileSync=write;}
 for (const reader of [lib,new Library(dir)]) assert.equal(reader.list()[0].revisionId,entry.revisionId);
 assert.ok(!fs.readdirSync(dir).some(x=>x.startsWith('.index-')));
});

test('DOI and arXiv aliases resolve one work, changed text retains earlier evidence',async t=>{
 const dir=directory(t);
 const lib=new Library(dir);
 const first=await lib.add({...paper,arxivId:'2312.03909'},undefined,model);
 const updated=await lib.add({...paper,abstract:'A new revision of the test.'},undefined,model);
 assert.equal(lib.size.papers,1);
 assert.equal(first.key,updated.key);
 assert.ok(lib.has({doi:'10.1000/example'}));
 assert.ok(lib.has({arxivId:'2312.03909'}));
 assert.notEqual(first.revisionId,updated.revisionId);
 assert.equal(JSON.parse(fs.readFileSync(first.rawFile)).abstract,paper.abstract);
});

test('oversized PDF, bad magic, redirects and scans do not produce evidence',async t=>{
 const dir=directory(t);
 const pdf=path.join(dir,'bad.pdf');
 fs.writeFileSync(pdf,'html');
 assert.throws(()=>checkPdf(pdf),/signature/);
 fs.truncateSync(pdf,64*1024*1024+1);
 assert.throws(()=>checkPdf(pdf),/64 MiB/);
 await assert.rejects(downloadPdf('https://arxiv.org/pdf/example',async(url,options)=>{
  assert.equal(options.redirect,'error');
  return new Response('%PDF-1.7',{headers:{'content-length':'999999999'}});
 }),/oversized/);
 const lib=new Library(dir);
 await assert.rejects(lib.add({...paper,abstract:''},[''],model),/OCR/);
 assert.equal(lib.size.papers,0);
});

test('concurrent publication of identical raw bytes does not replace an open source', t=>{
 const {retain}=require('../out/library');
 const dir=directory(t), bytes=Buffer.from('same revision');
 const original=fs.linkSync;
 let winningFile;
 try {
  fs.linkSync=(from,to)=>{
   fs.writeFileSync(to,bytes,{flag:'wx'});
   winningFile=fs.statSync(to).ino;
   original(from,to);
  };
  const target=retain(dir,bytes,'json');
  assert.equal(fs.statSync(target).ino,winningFile);
  assert.deepEqual(fs.readFileSync(target),bytes);
  fs.writeFileSync(target,'changed');
  assert.throws(()=>retain(dir,bytes,'json'),/checksum/);
 } finally {fs.linkSync=original;}
});
