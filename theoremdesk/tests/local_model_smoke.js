// Real inference is deliberately local-only. Qualify relocated package loaders
// with a short embedding and chat request, not another full drafting run.
const assert = require('node:assert/strict');
const path = require('node:path');
if (process.env.GITHUB_ACTIONS === 'true') throw Error('Run model inference locally only');
const resources = path.resolve(process.argv[2]);
if (process.env.TD_APPIMAGE_LIB) process.env.LD_LIBRARY_PATH = process.env.TD_APPIMAGE_LIB;
const out = path.join(resources, 'app/extensions/theoremdesk.theoremdesk-core/out');
const { findLocalAi, LlamaServer, embeddingQuery } = require(path.join(out, 'llm'));
const { dataDirectory } = require(path.join(out, 'tools'));
async function main() {
 const ai = findLocalAi(path.join(resources, 'tools'), process.platform, dataDirectory(process.platform, process.env, require('node:os').homedir()));
 assert.ok(ai?.chat.present && ai?.embedding.present, 'Both pinned models must already be imported');
 const result = { localOnly: true, server: ai.server, steps: [] };
 for (const kind of ['embedding', 'chat']) {
  let server;
  try {
   server = await LlamaServer.start(ai.server, kind, kind === 'chat' ? ai.chat : ai.embedding, { gpu: false, threads: 4, contextTokens: 2048, timeoutMs: 180000, log: line => console.error(line) });
   if (kind === 'embedding') {
    const vectors = await server.client().embed([embeddingQuery('What is a pendulum?'), 'A pendulum oscillates under gravity.']);
    assert.equal(vectors.length, 2);
    assert.ok(vectors[0].length > 0 && vectors.every(v => v.every(Number.isFinite)));
    result.steps.push({ name: 'packaged embedding inference', ok: true, dimension: vectors[0].length, backend: server.backend() });
   } else {
    const answer = await server.client().chat([{ role: 'user', content: 'What is the derivative of x^3 with respect to x? Answer with the expression only.' }], { thinking: false, temperature: 0, maxTokens: 64 });
    assert.match(answer.content, /3\s*\*?\s*x\s*\^?\s*2|3x²/);
    result.steps.push({ name: 'packaged chat inference', ok: true, response: answer.content, backend: server.backend() });
   }
  } finally { server?.stop(); }
 }
 console.log(JSON.stringify(result));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
