const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('module');
const load = Module._load;
const calls = [];
const window = {
	tabGroups: { all: [] },
	async showWarningMessage(question, options) { calls.push({ kind: 'warning', question, options }); return 'Open the Scripts'; },
	async showInformationMessage(question, options) { calls.push({ kind: 'information', question, options }); return 'Run Edited Scripts'; },
	async showTextDocument(uri) { calls.push({ kind: 'document', file: uri.fsPath }); },
};
let DraftCommands;
try {
	Module._load = function (name, parent, ...args) { return name === 'vscode' ? { window, Uri: { file: (file) => ({ fsPath: file }) } } : load.call(this, name, parent, ...args); };
	DraftCommands = require('../out/draftCommands').DraftCommands;
} finally { Module._load = load; }
test('opening a figure script permits editing before a separate explicit run choice', async () => {
	calls.length = 0;
	const draft = new DraftCommands({}, {});
	const allowed = await draft.approveScripts([{ figure: { figure_id: 'fig_curve', objective: 'Plot supplied data.' }, warnings: [] }], () => '/scratch/curve.py', false, new AbortController().signal);
	assert.equal(allowed, true);
	assert.equal(calls[0].options.modal, true);
	assert.equal(calls[1].kind, 'document');
	assert.equal(calls[2].kind, 'information');
	assert.notEqual(calls[2].options.modal, true, 'the author must be able to edit the underlying document');
	assert.match(calls[2].question, /Unsaved edits are included/);
});
test('cancelling progress while waiting for figure approval stops the stage', async () => {
	const draft = new DraftCommands({}, {});
	const abort = new AbortController();
	const pending = draft.scriptChoice(new Promise(() => {}), abort.signal);
	abort.abort();
	await assert.rejects(pending, /aborted/i);
});
test('declining script approval never opens an editor or offers an implicit run', async () => {
	calls.length = 0;
	const previous = window.showWarningMessage;
	window.showWarningMessage = async () => undefined;
	try {
		const draft = new DraftCommands({}, {});
		assert.equal(await draft.approveScripts([{ figure: { figure_id: 'fig_curve', objective: 'Data.' }, warnings: [] }], () => '/scratch/curve.py', false, new AbortController().signal), false);
		assert.equal(calls.length, 0);
	} finally { window.showWarningMessage = previous; }
});
