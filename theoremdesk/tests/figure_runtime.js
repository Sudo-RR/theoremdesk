// Real bundled Python/Matplotlib, no model or network. Keeps replay artifacts.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const [out, python] = process.argv.slice(2).map((p) => path.resolve(p));
const F = require(path.join(out, 'draft/figures'));
const { createAgentTools } = require(path.join(out, 'agentTools'));
const base = 'import matplotlib.pyplot as plt\n';
const cases = [
	['normal', 'plt.plot([0,1]);plt.savefig(OUT)'],
	['closed figure', 'plt.plot([0,1]);plt.close()'],
	['object figure', 'from matplotlib.figure import Figure\nf=Figure();f.subplots().plot([0,1]);f.savefig(OUT)'],
	['early successful exit', 'import sys\nplt.plot([0,1]);sys.exit(0)'],
	['alternate save name', 'plt.plot([0,1]);plt.savefig("other.png")'],
	['never draws', 'def plot():\n    plt.plot([0,1])', false],
	['raised error', 'raise RuntimeError("synthetic failure")', false],
	['unsuccessful exit', 'import sys\nsys.exit(2)', false],
	['Unicode', 'plt.plot([0,1]);plt.title("Valeurs carrées");plt.savefig(OUT)'],
	['missing series', 'plt.plot([0,1],[None,None]);plt.savefig(OUT)', true, 'no finite paired values'],
	['NaN series', 'import numpy as np\nplt.plot([0,1],[np.nan,np.nan]);plt.savefig(OUT)', true, 'no finite paired values'],
	['clipped series', 'plt.plot([0,1],[7,8]);plt.ylim(0,1);plt.savefig(OUT)', true, 'outside the axis limits'],
	['empty legend handle', 'plt.plot([],[],label="Legend only");plt.plot([0,1]);plt.legend();plt.savefig(OUT)'],
	['polar coordinates', 'ax=plt.subplot(projection="polar");ax.plot([-1,0],[1,2]);plt.savefig(OUT)'],
	['discarded figure', 'plt.figure();plt.plot([0,1],[None,None]);plt.close();plt.figure();plt.plot([0,1]);plt.savefig(OUT)'],
	['hidden series', 'line,=plt.plot([0,1],[None,None]);line.set_visible(False);plt.plot([0,1]);plt.savefig(OUT)'],
	['segment crossing limits', 'plt.plot([-2,2],[0.5,0.5]);plt.xlim(0,1);plt.ylim(0,1);plt.savefig(OUT)'],
];

async function main() {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-figure-runtime-'));
	const steps = [];
	for (const [index, [name, code, succeeds = true, warning]] of cases.entries()) {
		const dir = path.join(root, String(index)); fs.mkdirSync(dir);
		const pdf = path.join(dir, 'figure.pdf');
		const tool = createAgentTools({ root: dir, python, sources: [] }).find((t) => t.name === 'run_python');
		const output = await tool.run({ code: F.runnableScript(base + code, pdf) });
		const notes = F.figureRuntimeNotes(output);
		const ran = /^Exit 0/.test(output) && fs.existsSync(pdf) && fs.statSync(pdf).size > 0;
		const ok = ran === succeeds && (warning ? notes.length === 1 && notes[0].includes(warning) : notes.length === 0) && !fs.existsSync(path.join(dir, 'other.png'));
		steps.push({ name, ok, notes, ...(ok ? {} : { output }) });
		console.log(`${ok ? 'ok' : 'FAIL'} ${name}`);
	}
	const report = { ok: steps.every((s) => s.ok), root, steps };
	fs.writeFileSync(path.join(root, 'results.json'), JSON.stringify(report, null, 2));
	console.log(JSON.stringify(report, null, 2));
	if (!report.ok) { process.exitCode = 1; }
}
main().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
