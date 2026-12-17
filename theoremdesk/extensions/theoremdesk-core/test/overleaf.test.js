const test = require('node:test');
const assert = require('node:assert/strict');
test('optional Overleaf connection only opens details or the upstream view', async () => {
 const calls = [];
 let installed, choice;
 const vscode = {
  extensions: {getExtension:id=>id.startsWith('overleaf-workshop.') && installed},
  commands: {executeCommand:(...args)=>calls.push(args)},
  window: {showInformationMessage:()=>choice}
 };
 const Module = require('node:module'), previous = Module._load;
 try {
  Module._load = function(id,...args){return id==='vscode'?vscode:previous.call(this,id,...args)};
  const {connectOverleaf} = require('../out/latex');
  await connectOverleaf();
  choice='Install / Enable';
  await connectOverleaf();
  installed={packageJSON:{version:'0.15.9'}};
  choice='Open Overleaf View';
  await connectOverleaf();
  assert.deepEqual(calls,[['extension.open','overleaf-workshop.overleaf-workshop'],['workbench.view.extension.overleaf-workshop']]);
 } finally {Module._load=previous;}
});
