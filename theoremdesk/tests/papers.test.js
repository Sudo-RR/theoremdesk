const assert = require('node:assert/strict');
const test = require('node:test');
const manifest = require('./papers.json');
const sources = require('./paper_sources.json');
const sha = /^[a-f0-9]{64}$/;

test('research manifest pins public metadata, physical pages and a closed evaluation split',()=>{
 const evidence = new Set();
 assert.equal(manifest.papers.length,25);
 assert.equal(sources.length,manifest.papers.length);
 for(const paper of manifest.papers){
  assert.match(paper.id,/^\d{4}\.\d{4,5}$/);
  const source=sources.find(s=>s.id===paper.id);
  assert.ok(source.title && Number(source.version)>0 && source.rights);
  assert.match(paper.sha256,sha);
  for(const passage of paper.evidence) {
   assert.match(passage.sha256,sha);
   assert.equal(passage.key,paper.id+'#'+passage.page);
   assert.ok(passage.page>=1 && passage.start>=0 && passage.end>passage.start);
   assert.ok(!evidence.has(passage.key));
   evidence.add(passage.key);
  }
 }
 assert.equal(evidence.size,50);
 assert.equal(manifest.questions.length,64);
 assert.equal(manifest.questions.filter(q=>!q.gold.length).length,10);
 assert.equal(manifest.questions.filter(q=>q.gold.length>1).length,4);
 manifest.questions.forEach((q,i)=>{
  assert.equal(q.id,i);
  assert.ok(q.question.trim() && ['development','held-out'].includes(q.split));
  for(const key of q.gold) assert.ok(evidence.has(key));
 });
});

test('published CPU evaluation matches the corpus and retains failed answers', () => {
 const receipt = require('./paper_results_windows.json');
 const digest = require('node:crypto').createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
 assert.equal(receipt.manifest, digest);
 for (const name of ['legacy','dense','lexical','hybrid']) {
  const mode = receipt.modes[name];
  assert.equal(mode.rows.length, manifest.questions.length);
  mode.rows.forEach((row, i) => {
   assert.equal(row.id, i);
   assert.equal(row.total, manifest.questions[i].gold.length);
   assert.equal(row.split, manifest.questions[i].split);
   assert.match(row.checksum, sha);
   assert.ok(row.ranks.every(rank => Number.isInteger(rank) && rank >= 1 && rank <= 10));
  });
  const held = mode.rows.filter(r => r.total && r.split === 'held-out');
  assert.equal(held.length, 24);
  assert.equal(mode.summary['held-out'].mrr, held.reduce((n,r) => n + (r.ranks.length ? 1/r.ranks[0] : 0), 0)/held.length);
 }
 const {chat} = require('./paper_metrics')(receipt);
 assert.equal(chat.positiveCited, 5);
 assert.equal(chat.errors, 1);
 assert.equal(chat.unverified, 2);
 assert.equal(chat.abstained, 10);
 assert.equal(chat.references, 8);
 assert.equal(chat.resolved, chat.references);
 assert.equal(chat.humanSupport, null);
});
