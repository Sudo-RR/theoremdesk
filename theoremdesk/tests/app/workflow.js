// Synthetic model replies; real Python, LaTeX, commands, editors, approvals,
// diff application and resume. Run only in an empty temporary workspace.
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vscode = require('vscode');

const goodScript = 'import matplotlib.pyplot as plt\nplt.plot([0, 1, 2, 3], [0, 1, 4, 9])\nplt.xlabel("x")\nplt.ylabel("square value")\nplt.savefig(OUT, bbox_inches="tight")\nplt.close()';
const badScript = 'raise RuntimeError("the original script must not run unedited")';
const ending = [
	'We described the supplied square-value series and represented those values in the accompanying discussion. The result concerns precisely the points given in the materials, so its status is a reported numerical example. The manuscript does not claim an additional theorem or evidence from a separate experiment.',
	'The scope is limited to that supplied series and its stated relation. The text and any included figure provide complementary descriptions of the same values. A plot makes their pattern easier to inspect, but does not by itself establish a general result beyond the data.',
	'This example therefore illustrates how the provided material can be assembled into a consistent mathematical account. Its interpretation should remain tied to the available evidence and the stated setting. Broader claims would require further material, and are left outside the conclusions of this draft.',
].join('\n\n');

function fakeModel(scripts = [], options = {}) {
	return { model: 'deterministic-workflow-test', figureCalls: 0, sectionTitles: [], async chat(messages) {
		let content;
		if (/You write a short Python script/.test(messages[0].content)) {
			this.figureCalls++;
			assert.ok(scripts.length, 'unexpected figure rewrite');
			content = '```python\n' + scripts.shift() + '\n```\nCaption: Supplied square-value series.';
		} else if (/You write the abstract/.test(messages[0].content)) {
			content = 'We describe the supplied square-value series as a numerical example. The account is limited to the data given in the materials.';
		} else {
			const title = /## The section to write: \d+\. ([^\n]+)/.exec(messages.at(-1).content)?.[1];
			assert.ok(title, 'unexpected compiler-fix or model call');
			this.sectionTitles.push(title);
			if (title === options.abortAt) { throw new Error('AbortError: interrupted by the workflow test'); }
			if (title === 'Introduction' && options.noIntroduction) { throw new Error('A resumed section was written again'); }
			const body = title === 'Introduction' ? options.introduction || 'This numerical example describes the supplied square-value series.'
				: title === 'Conclusion' ? ending
					: '\\begin{result}\\label{res:squares}\nThe supplied pairs are $(0,0)$, $(1,1)$, $(2,4)$ and $(3,9)$.\n\\end{result}\n\n' + (options.figure ? 'Figure~\\ref{fig:squares} shows the supplied series.' : 'The statement describes the data supplied in the materials.');
			content = '```latex\n\\section{' + title + '}\n' + body + '\n```';
		}
		return { content, toolCalls: [], finishReason: 'stop' };
	} };
}

exports.run = async function (ext, step) {
	const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
	assert.deepEqual(fs.readdirSync(root).filter((name) => name !== '.vscode'), [], 'Use an empty scratch workspace for this test');
	const dir = path.join(root, '.theoremdesk', 'draft');
	const manuscript = path.join(root, 'manuscript', 'main.tex');
	fs.mkdirSync(path.dirname(manuscript), { recursive: true }); fs.mkdirSync(dir, { recursive: true });
	const skeleton = (kind = 'article') => '\\documentclass{' + kind + '}\n\\begin{document}\n\\begin{abstract}\n% Write the abstract here.\n\\end{abstract}\n\\end{document}\n';
	fs.writeFileSync(manuscript, skeleton());
	const sections = ['Introduction', 'Results', 'Conclusion'].map((title, i) => ({ title, purpose: 'Describe the supplied example.', points: ['Present only the supplied square-value data.'], uses: i ? ['R1'] : [], subsections: [] }));
	const outline = { title: 'A supplied square-value series', summary: 'The supplied points are x=0,1,2,3 with square values 0,1,4,9.', sections, results: [{ label: 'res:squares', kind: 'numerical_result', statement: 'The supplied pairs are (0,0), (1,1), (2,4), (3,9).', evidence: 'numerical', materials: ['R1'], lean_name: '' }], figures: [{ figure_id: 'fig_squares', objective: 'Plot the supplied square-value series.', materials: ['R1'] }] };
	const saveOutline = () => fs.writeFileSync(path.join(dir, 'outline.json'), JSON.stringify(outline));
	saveOutline();
	fs.writeFileSync(path.join(dir, 'materials.json'), JSON.stringify({ version: 1, root, manuscript: { file: 'manuscript/main.tex', sections: [] }, items: [{ id: 'R1', kind: 'result', title: 'Square-value series', source: 'supplied data', text: 'x = 0, 1, 2, 3; y = 0, 1, 4, 9. This is a supplied numerical example.' }], notes: [] }));
	fs.writeFileSync(path.join(dir, 'citations.json'), '[]');
	const figureState = () => JSON.parse(fs.readFileSync(path.join(dir, 'figures.json'), 'utf8'));
	let mode = 'edited-handoff', editedDoc, unsavedWasVisible = false;
	const questions = [];
	const approve = async (question, diffOpen) => {
		questions.push({ question, diffOpen });
		if (/made for this draft already/.test(question)) { return mode === 'keep' ? 'Keep Them' : 'Make Them Again'; }
		if (/^Run \d+ figure script/.test(question)) { return mode === 'cancel' ? undefined : mode === 'edited-handoff' ? 'Open the Scripts' : 'Run'; }
		if (/fixed by the model/.test(question)) { return 'Run'; }
		if (/^Edit the scripts/.test(question)) {
			editedDoc = await vscode.workspace.openTextDocument(path.join(dir, 'figures', 'fig_squares.py'));
			const edit = new vscode.WorkspaceEdit();
			edit.replace(editedDoc.uri, new vscode.Range(editedDoc.positionAt(0), editedDoc.positionAt(editedDoc.getText().length)), goodScript + '\nfrom pathlib import Path\nPath("edited-buffer-ran.txt").write_text("visible editor buffer")\n');
			await vscode.workspace.applyEdit(edit);
			unsavedWasVisible = editedDoc.isDirty && fs.readFileSync(editedDoc.uri.fsPath, 'utf8').includes('must not run unedited');
			return 'Run Edited Scripts';
		}
		if (/figures? for the draft/.test(question)) { return mode === 'edited-handoff' ? 'Write the Sections' : undefined; }
		if (/^Apply the drafted sections/.test(question)) { return 'Apply'; }
		if (/already written for this outline/.test(question)) { return mode === 'resume' ? 'Write the Other 2' : 'Rewrite All'; }
		if (/^The outline asks for/.test(question)) { return 'Write Without Them'; }
		return undefined;
	};
	const resetMain = async (text) => {
		const doc = await vscode.workspace.openTextDocument(manuscript), edit = new vscode.WorkspaceEdit();
		edit.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), text);
		await vscode.workspace.applyEdit(edit); await doc.save();
	};
	const clearSections = () => {
		const target = path.resolve(dir, 'sections');
		assert.ok(target.startsWith(path.resolve(root) + path.sep), 'cleanup must stay in the scratch project');
		fs.rmSync(target, { recursive: true, force: true });
	};
	try {
		const editedModel = fakeModel([badScript], { figure: true });
		ext.exports.testing.draft(editedModel, approve);
		await vscode.commands.executeCommand('theoremdesk.draft.figures');
		const first = figureState();
		step('Open the Scripts runs unsaved editor changes only after explicit approval', unsavedWasVisible && fs.existsSync(path.join(root, 'edited-buffer-ran.txt')) && editedModel.figureCalls === 1 && first.figures.length === 1, questions);
		const state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
		const applied = fs.readFileSync(manuscript, 'utf8');
		step('figures hand off to complete section/abstract writing, real compile and a diff', state.stage === 'sections' && state.compiles === true && editedModel.sectionTitles.length === 3 && applied.includes('\\includegraphics') && questions.some((q) => /^Apply the drafted sections/.test(q.question) && q.diffOpen), state);
		await editedDoc.save();
		const doc = await vscode.workspace.openTextDocument(manuscript); await vscode.window.showTextDocument(doc);
		assert.notEqual(doc.getText(), skeleton(), 'an actual section edit must exist before undo');
		await vscode.commands.executeCommand('undo'); await doc.save();
		step('the whole generated manuscript including its new figure can be undone', doc.getText() === skeleton(), 'Ctrl+Z restored the empty manuscript');
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');

		mode = 'keep'; const keepModel = fakeModel([]), figureFile = path.join(path.dirname(manuscript), first.figures[0].file), before = fs.statSync(figureFile).mtimeMs;
		ext.exports.testing.draft(keepModel, approve); await vscode.commands.executeCommand('theoremdesk.draft.figures');
		step('Keep Them reuses a generated figure without a model call or Python rerun', keepModel.figureCalls === 0 && figureState().figures.length === 1 && fs.statSync(figureFile).mtimeMs === before, 'Existing figure unchanged');
		mode = 'again'; const again = fakeModel([goodScript]);
		ext.exports.testing.draft(again, approve); await vscode.commands.executeCommand('theoremdesk.draft.figures');
		step('Make Them Again generates and approves a fresh script', again.figureCalls === 1 && figureState().figures.length === 1 && fs.statSync(figureFile).mtimeMs > before, 'The figure was regenerated');

		outline.figures = [{ figure_id: 'fig_repaired', objective: 'Plot the supplied series.', materials: ['R1'] }]; saveOutline();
		const fixed = fakeModel([badScript, goodScript]); const previousQuestions = questions.length;
		ext.exports.testing.draft(fixed, approve); await vscode.commands.executeCommand('theoremdesk.draft.figures');
		step('a failing figure script is fixed once and requires a second approval', fixed.figureCalls === 2 && figureState().figures.some((f) => f.id === 'fig_repaired') && questions.slice(previousQuestions).some((q) => /fixed by the model/.test(q.question)), 'Failure and approved repair used real Python');

		outline.figures = [{ figure_id: 'fig_cancelled', objective: 'A plot to decline.', materials: ['R1'] }]; saveOutline();
		mode = 'cancel'; const declined = fakeModel([goodScript + '\nfrom pathlib import Path\nPath("declined-script-ran.txt").write_text("bad")']);
		ext.exports.testing.draft(declined, approve); await vscode.commands.executeCommand('theoremdesk.draft.figures');
		step('declining a figure script never executes it', !fs.existsSync(path.join(root, 'declined-script-ran.txt')) && !fs.existsSync(path.join(path.dirname(manuscript), 'figures', 'fig_cancelled.pdf')) && /Not run/.test(fs.readFileSync(path.join(dir, 'figures.md'), 'utf8')), 'Script saved for review, not executed');

		outline.figures = [{ figure_id: 'fig_plot_review', objective: 'Plot the supplied values.', materials: ['R1'] }]; saveOutline();
		mode = 'again'; const reviewStart = questions.length;
		const emptySeries = fakeModel(['import matplotlib.pyplot as plt\nplt.plot([0,1],[None,None])\nplt.savefig(OUT)']);
		ext.exports.testing.draft(emptySeries, approve); await vscode.commands.executeCommand('theoremdesk.draft.figures');
		step('missing plotted values are flagged in the figure report and handoff', /no finite paired values/.test(fs.readFileSync(path.join(dir, 'figures.md'), 'utf8')) && questions.slice(reviewStart).some((q) => /Review the plot warnings/.test(q.question)), 'Advisory diagnostics remain visible before using the figure');
		mode = 'keep'; const keepReview = fakeModel([]);
		ext.exports.testing.draft(keepReview, approve); await vscode.commands.executeCommand('theoremdesk.draft.figures');
		step('Keep Them preserves runtime plot warnings without regenerating the figure', keepReview.figureCalls === 0 && figureState().figures[0].runtimeNotes.some((n) => /no finite paired values/.test(n)) && /no finite paired values/.test(fs.readFileSync(path.join(dir, 'figures.md'), 'utf8')), 'Saved diagnostics remain attached to the reused figure');

		fs.rmSync(path.join(dir, 'figures.json')); mode = 'without';
		const without = fakeModel([]);
		ext.exports.testing.draft(without, approve); await vscode.commands.executeCommand('theoremdesk.draft.sections');
		step('Write Without Them completes a manuscript without the missing figures', !fs.readFileSync(manuscript, 'utf8').includes('\\includegraphics') && JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).compiles === true && questions.some((q) => /^The outline asks for/.test(q.question)), 'Missing-figure choice honoured');

		outline.figures = []; saveOutline(); await resetMain(skeleton()); clearSections(); mode = 'partial';
		const interrupted = fakeModel([], { abortAt: 'Results' });
		ext.exports.testing.draft(interrupted, approve); await vscode.commands.executeCommand('theoremdesk.draft.sections');
		const intro = path.join(dir, 'sections', '01-introduction.tex');
		const panel = ext.exports.testing.draftPanel().find((s) => s.label === 'Write the Sections');
		step('an interrupted section run saves completed work and shows partial progress', fs.existsSync(intro) && !fs.existsSync(path.join(dir, 'sections', '02-results.tex')) && fs.readFileSync(manuscript, 'utf8') === skeleton() && /1 of 3 saved.*resume/.test(panel.description), panel);
		fs.writeFileSync(intro, fs.readFileSync(intro, 'utf8').replace(/\n/g, '\r\n'));
		const savedBody = fs.readFileSync(intro, 'utf8').split('\n').slice(1).join('\n');
		mode = 'resume'; const resume = fakeModel([], { noIntroduction: true });
		ext.exports.testing.draft(resume, approve); await vscode.commands.executeCommand('theoremdesk.draft.sections');
		step('Write the Other N resumes without regenerating a CRLF saved section', resume.sectionTitles.join('|') === 'Results|Conclusion' && fs.readFileSync(intro, 'utf8').split('\n').slice(1).join('\n') === savedBody && JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).compiles === true, resume.sectionTitles);
		mode = 'rewrite'; const rewrite = fakeModel([], { introduction: 'This rewritten introduction describes exactly the supplied data.' });
		ext.exports.testing.draft(rewrite, approve); await vscode.commands.executeCommand('theoremdesk.draft.sections');
		step('Rewrite All regenerates every generated section', rewrite.sectionTitles.length === 3 && fs.readFileSync(manuscript, 'utf8').includes('This rewritten introduction'), rewrite.sectionTitles);

		for (const kind of ['revtex4-2', 'elsarticle']) {
			await resetMain(skeleton(kind)); const other = fakeModel([]);
			ext.exports.testing.draft(other, approve); await vscode.commands.executeCommand('theoremdesk.draft.sections');
			step(`a no-notebook ${kind} manuscript completes section writing and compilation`, JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).compiles === true && fs.readFileSync(manuscript, 'utf8').includes('\\documentclass{' + kind + '}'), kind);
		}
		const author = '\\section{Reference images}\\label{sec:author}\nThe author keeps this paragraph and Figure~\\ref{fig:author}.\n\n\\begin{figure*}\n\\begin{subfigure}{.45\\textwidth}\\includegraphics[width=\\linewidth]{figures/fig_squares.pdf}\\caption{Gauche.}\\label{fig:left}\\end{subfigure}\n\\begin{subfigure}{.45\\textwidth}\\includegraphics[width=\\linewidth]{figures/fig_squares.pdf}\\caption{Droite.}\\label{fig:right}\\end{subfigure}\n\\caption{Comparaison des valeurs carrées.}\\label{fig:author}\n\\end{figure*}';
		await resetMain('\\documentclass{article}\n\\usepackage{graphicx,subcaption}\n\\begin{document}\n' + author + '\n\\end{document}\n');
		const special = fakeModel([]); ext.exports.testing.draft(special, approve); await vscode.commands.executeCommand('theoremdesk.draft.sections');
		const final = fs.readFileSync(manuscript, 'utf8');
		step('author figure-star, subfigures and a Unicode caption survive drafting without notebooks', final.includes(author) && (final.match(/\\begin\{figure\*\}/g) || []).length === 1 && JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).compiles === true, 'Original author content retained and compiled');
	} finally { ext.exports.testing.draft(); }
};
