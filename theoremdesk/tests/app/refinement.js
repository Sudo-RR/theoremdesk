// Deterministic review responses inside the real app. Compilation, diff
// editors, apply, save and undo are real; no cloud model or account is used.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const vscode = require('vscode');

exports.run = async function (ext, step) {
	const initialPanel = ext.exports.testing.draftPanel();
	step('the Draft panel shows six stages with prerequisites in an empty project', initialPanel.length === 6 && initialPanel[0].command === 'theoremdesk.draft.start' && initialPanel.slice(1).every((s) => !s.command), initialPanel);
	const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
	const dir = path.join(root, '.theoremdesk', 'draft');
	const manuscript = path.join(root, 'manuscript', 'main.tex');
	fs.mkdirSync(path.join(root, 'manuscript', 'generated'), { recursive: true });
	fs.mkdirSync(path.join(dir, 'sections'), { recursive: true });
	fs.writeFileSync(path.join(root, 'manuscript', 'generated', 'value.tex'), 'The symbolic calculation gives $T = 4K(k)$.\n');
	const author = '\\section{Introduction}\\label{sec:introduction}\nThese are the author\'s own words, kept exactly.\n\n\\generated{generated/value.tex}{notebooks/period.ipynb}';
	const generated = '\\section{Conclusion}\\label{sec:conclusion}\nThe period follows from quadrature.\nSee Section~\\ref{sec:introduction}.';
	const source = `\\documentclass{article}\n\\newcommand{\\generated}[2]{\\input{#1}}\n\\begin{document}\n\\begin{abstract}\nWe compute the period symbolically.\n\\end{abstract}\n${author}\n\n${generated}\n\\end{document}\n`;
	const authorAbstract = /\\begin\{abstract\}[\s\S]*?\\end\{abstract\}/.exec(source)[0];
	fs.writeFileSync(manuscript, source);
	const outline = { title: 'Pendulum', summary: 'A symbolic period calculation.', results: [{ label: 'prop:period', kind: 'proposition', statement: 'The period follows from quadrature.', evidence: 'computed', materials: ['R1'], lean_name: '' }], sections: ['Introduction', 'Conclusion'].map((title) => ({ title, purpose: 'Explain the calculation.', points: [], uses: ['R1'], subsections: [] })), figures: [] };
	fs.writeFileSync(path.join(dir, 'outline.json'), JSON.stringify(outline));
	fs.writeFileSync(path.join(dir, 'materials.json'), JSON.stringify({ version: 1, root, manuscript: { file: 'manuscript/main.tex', sections: ['Introduction', 'Conclusion'] }, items: [{ id: 'R1', kind: 'result', source: 'generated/value.tex', title: 'Period', text: 'T = 4 K(k).' }], notes: [] }));
	fs.writeFileSync(path.join(dir, 'citations.json'), '[]');
	const resetOwnership = () => {
		fs.writeFileSync(path.join(dir, 'applied.tex'), source);
		fs.writeFileSync(path.join(dir, 'author-text.json'), JSON.stringify([author, authorAbstract]));
		fs.rmSync(path.join(dir, 'review.json'), { force: true });
	};
	resetOwnership();
	const commands = await vscode.commands.getCommands(true);
	step('Review and Revise is registered', commands.includes('theoremdesk.draft.review'), 'theoremdesk.draft.review');
	const axes = ['originality', 'quality', 'clarity', 'significance', 'soundness', 'presentation', 'contribution', 'overall', 'confidence'];
	const progressRows = [];
	let checkedConcurrentRun = false;
	const fake = () => {
		let reviews = 0, plans = 0;
		return { model: 'deterministic-app-test', async chat(_messages, options) {
			let value;
			if (options.jsonSchema.name === 'draft_review') {
				progressRows.push(ext.exports.testing.draftPanel().find((s) => s.label === 'Review and Revise'));
				if (!checkedConcurrentRun) { checkedConcurrentRun = true; await vscode.commands.executeCommand('theoremdesk.draft.sections'); }
				reviews++;
				value = { scores: { ...Object.fromEntries(axes.map((k) => [k, 5])), overall: reviews === 1 ? 5 : 6 }, summary: 'A grounded symbolic derivation.', weaknesses: ['Clarify the method.'], revisions: ['Name the symbolic computation.'] };
			} else {
				plans++;
				value = { summary: 'Clarify quadrature.', edits: plans === 1 ? [{ before: 'The period follows from quadrature.', after: 'The period is computed symbolically by quadrature.', reason: 'Match the computed evidence.' }] : [] };
			}
			return { content: JSON.stringify(value), toolCalls: [], finishReason: 'stop' };
		} };
	};
	const questions = [];
	try {
		ext.exports.testing.draft(fake(), (question, diffOpen) => { questions.push({ question, diffOpen }); return question === 'Apply the reviewed draft?' ? 'Apply' : undefined; });
		await vscode.commands.executeCommand('theoremdesk.draft.review');
		const checkpoint = JSON.parse(fs.readFileSync(path.join(dir, 'review.json'), 'utf8'));
		const applied = fs.readFileSync(manuscript, 'utf8');
		step('review compiles, resolves references, scores and keeps an improving candidate', checkpoint.complete && checkpoint.rounds[0].accepted && /^Compiled /.test(checkpoint.compileReport) && !/undefined|Label\(s\)/.test(checkpoint.compileReport), JSON.stringify(checkpoint.rounds.map((r) => ({ round: r.round, accepted: r.accepted, reason: r.reason }))));
		step('review opens a real diff and applies with author words and generated inputs intact', questions.some((q) => q.question === 'Apply the reviewed draft?' && q.diffOpen) && applied.includes('computed symbolically by quadrature') && applied.includes(author), questions);
		step('the Draft panel shows live progress and blocks simultaneous stages', progressRows.some((s) => /reviewing the baseline/.test(s.description) && !s.command) && questions.every((q) => q.question === 'Apply the reviewed draft?'), progressRows);
		const doc = await vscode.workspace.openTextDocument(manuscript);
		await vscode.window.showTextDocument(doc);
		assert.notEqual(doc.getText(), source, 'undo check must start with an actual edit');
		await vscode.commands.executeCommand('undo');
		await doc.save();
		step('the applied reviewed draft is undoable', doc.getText() === source && fs.readFileSync(manuscript, 'utf8') === source, 'Ctrl+Z restored the original manuscript');

		resetOwnership();
		ext.exports.testing.draft(fake(), () => undefined);
		await vscode.commands.executeCommand('theoremdesk.draft.review');
		step('declining review application leaves the manuscript unchanged', fs.readFileSync(manuscript, 'utf8') === source && fs.existsSync(path.join(dir, 'reviewed.tex')), 'Proposal saved without applying');

		resetOwnership();
		const abstractModel = fake();
		const originalChat = abstractModel.chat.bind(abstractModel);
		abstractModel.chat = async (...args) => {
			const reply = await originalChat(...args);
			if (args[1].jsonSchema.name === 'draft_revision') {
				const plan = JSON.parse(reply.content);
				if (plan.edits.length) { plan.edits = [{ before: 'We compute the period symbolically.', after: 'We derive the period symbolically.', reason: 'Change the abstract.' }]; }
				reply.content = JSON.stringify(plan);
			}
			return reply;
		};
		ext.exports.testing.draft(abstractModel, () => undefined);
		await vscode.commands.executeCommand('theoremdesk.draft.review');
		const abstractReview = JSON.parse(fs.readFileSync(path.join(dir, 'review.json'), 'utf8'));
		step('review protects an author-owned abstract', fs.readFileSync(manuscript, 'utf8') === source && /author text/.test(abstractReview.rounds[0].reason), abstractReview.rounds[0].reason);

		resetOwnership();
		ext.exports.testing.draft(fake(), async (question) => {
			if (question !== 'Apply the reviewed draft?') { return undefined; }
			const edit = new vscode.WorkspaceEdit();
			edit.insert(doc.uri, new vscode.Position(0, 0), '% Author edited during review\n');
			await vscode.workspace.applyEdit(edit);
			await doc.save();
			return 'Apply';
		});
		await vscode.commands.executeCommand('theoremdesk.draft.review');
		step('review refuses to overwrite edits made during the run', doc.getText() === '% Author edited during review\n' + source, 'Stale proposal was not applied');

		// Write the Sections must also preserve author text (B4). Keep a
		// generated section on disk so this path needs no generative model.
		const restore = new vscode.WorkspaceEdit();
		restore.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), source);
		await vscode.workspace.applyEdit(restore); await doc.save();
		resetOwnership();
		fs.writeFileSync(path.join(dir, 'sections', '02-conclusion.tex'), '% TheoremDesk draft section: Conclusion\n' + generated + '\n');
		ext.exports.testing.draft({ model: 'must-not-write-author-text', async chat() { throw new Error('Existing sections should be reused'); } }, (question) => {
			if (/already written/.test(question)) { return 'Use Them'; }
			if (/^Apply the drafted sections/.test(question)) { return 'Apply'; }
			return undefined;
		});
		await vscode.commands.executeCommand('theoremdesk.draft.sections');
		const kept = fs.readFileSync(manuscript, 'utf8');
		const sectionReport = fs.readFileSync(path.join(dir, 'sections.md'), 'utf8');
		step('Write the Sections keeps author paragraphs, abstract and generated text inputs (B4)', kept.includes(author) && kept.includes('We compute the period symbolically.') && /Kept the existing author section unchanged/.test(sectionReport), 'Existing author section and generated input retained byte for byte');
		await vscode.commands.executeCommand('theoremdesk.draft.open');
		const panel = ext.exports.testing.draftPanel();
		step('the Draft panel opens and reflects saved outputs after a completed stage', panel.length === 6 && panel.find((s) => s.label === 'Write the Sections').description === 'Assembled draft saved' && panel.find((s) => s.label === 'Review and Revise').command === 'theoremdesk.draft.review', panel);
		if (process.env.TD_APP_TEST_HOLD_MS) {
			const commands = await vscode.commands.getCommands(true);
			if (commands.includes('notifications.clearAll')) { await vscode.commands.executeCommand('notifications.clearAll'); }
			await new Promise((resolve) => setTimeout(resolve, Math.min(45_000, Math.max(0, Number(process.env.TD_APP_TEST_HOLD_MS) || 0))));
		}
	} finally { ext.exports.testing.draft(); }
};
