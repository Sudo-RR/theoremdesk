// Original synthetic passages. No network or weights. Gold pages are physical.
const {Library} = require('../out/library');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const hash = x => require('node:crypto').createHash('sha256').update(JSON.stringify(x)).digest('hex');
const corpus = [
 ['Wave packets','The oscillator ground state is Gaussian in position space.'],
 ['Spin chains','Baxter relations determine the transfer matrix eigenvalues.'],
 ['Dispersive waves','A solitary KdV pulse travels with speed proportional to amplitude.'],
 ['Topology','Every continuous image of a compact space remains compact.'],
];
const queries = [['Gaussian ground state',0], ['Baxter eigenvalues',1], ['KdV amplitude',2], ['compact image',3], ['neutrino mass',null]];
const model = {fingerprint:'synthetic-terms-v1', async embed(texts) {
 return texts.map(x => {
  const a = [/gaussian/i,/spin|baxter/i,/pulse|speed/i,/compact/i,/./].map(r => +r.test(x));
  return Float32Array.from(a,n => n / Math.hypot(...a));
 });
}};
async function evaluate(mode) {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(),'td-eval-'));
 try {
  const lib = new Library(dir);
  for (const [i,[title,page]] of corpus.entries())
   await lib.add({title,authors:[],year:0,url:'',doi:'fixture/'+i},[page],model);
  const ranks = [], results = [];
  for (const [id,[question,gold]] of queries.entries()) {
   const hits = await lib.search(question,model,{mode,limit:10});
   const ordered = hits.map(h=>[h.paper.doi,h.chunk.page ?? 'abstract']);
   results.push({id,ordered});
   if(gold!==null) ranks.push(ordered.findIndex(([doi,page])=>doi==='fixture/'+gold && page===1)+1);
  }
  const mean = f => ranks.reduce((s,n)=>s+f(n),0)/ranks.length;
  return {mode,model:model.fingerprint,fixture:hash([corpus,queries]),results,checksum:hash(results),
   mrr:mean(n=>n?1/n:0),recall:mean(n=>+!!n),ndcg:mean(n=>n?1/Math.log2(n+1):0)};
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
}
module.exports = evaluate;
if(require.main===module) evaluate(process.argv[2]||'legacy').then(x=>console.log(JSON.stringify(x,null,2)));
