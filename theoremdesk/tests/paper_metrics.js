// Paired resampling of the same held-out question IDs. Descriptive only:
// queries share papers, so independent-query intervals can be optimistic.
const manifest = require('./papers.json');

function summarize(receipt) {
 const {legacy, hybrid} = receipt.modes;
 const delta = legacy.rows.filter(r => r.total && r.split === 'held-out').map(r => {
  const other = hybrid.rows.find(h => h.id === r.id);
  const rr = row => row.ranks.length ? 1 / row.ranks[0] : 0;
  return rr(other) - rr(r);
 });
 let seed = 20261217;
 function draw() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return delta[Math.floor(delta.length * seed / 4294967296)];
 }
 const boot = Array.from({length:10000}, () => delta.reduce(sum => sum + draw(), 0) / delta.length).sort((a,b) => a-b);
 const result = {
  n: delta.length, improved: delta.filter(d => d > 0).length,
  unchanged: delta.filter(d => d === 0).length,
  worse: delta.filter(d => d < 0).length, interval95: [boot[249],boot[9749]]
 };
 if (receipt.chat) {
  const answers = receipt.chat.answers;
  const negatives = answers.filter(a => manifest.questions[a.id].gold.length === 0);
  const positives = answers.filter(a => manifest.questions[a.id].gold.length > 0);
  const cited = answers.filter(a => a.status === 'cited');
  const times = answers.map(a => a.ms).sort((a,b) => a-b);
  result.chat = {
   errors:answers.filter(a=>a.status==='error').length,
   unverified:answers.filter(a=>a.status==='unverified').length,
   abstained:negatives.filter(a=>a.status==='insufficient_evidence').length,
   negatives:negatives.length,
   positives:positives.length,
   positiveCited:positives.filter(a=>a.status==='cited').length,
   cited:cited.length,
   references:cited.reduce((s,a)=>s+a.cited.length,0),
   resolved:cited.reduce((s,a)=>s+a.cited.filter(n=>!!a.keys[n-1]).length,0),
   medianMs:times[Math.ceil(times.length/2)-1],p95Ms:times[Math.ceil(.95*times.length)-1],
   humanSupport:null
  };
 }
 return result;
}

module.exports = summarize;
if (require.main === module) console.log(JSON.stringify(summarize(require(require('path').resolve(process.argv[2]))),null,2));
