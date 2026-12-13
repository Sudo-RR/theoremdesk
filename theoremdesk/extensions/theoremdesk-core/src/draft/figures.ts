// Draft the Paper, stage 4: the figures. The manuscript's own figures are
// kept (their environments verbatim: the author's graphics, captions and
// labels), and each figure the outline asks for that none of them covers is
// made by a short Matplotlib script the model writes from the figure's
// materials. The scripts run with TheoremDesk's Python only after the author
// approves them; a script that fails is sent back once with its error.
// TheoremDesk then places every figure in its section itself (the model only
// refers to it with \ref), so a small model can't break a figure's path or
// environment. Free of the `vscode` API.
//
// Adapted from PaperOrchestra's plotting agent and its section-writing
// prompt's figure rules (Google Research, Apache-2.0; see NOTICE): figures
// are made before the sections, each from the materials its plan names, with
// a caption, and every figure is used and referenced in the text, before the
// conclusion. PaperOrchestra draws with an image model refined by a vision
// critic; TheoremDesk has neither, so it plots with Matplotlib from the
// materials' formulas and data, and checks the script instead of the image.

import * as fs from 'fs';
import * as path from 'path';
import { ChatMessage } from '../llm';
import { JsonModel } from '../wizard';
import { Materials } from './materials';
import { Outline } from './outline';
import { checkNumbers, claimsLean, escapeTextUnderscores, isFraming, knownNumber, materialBlock, numbersIn } from './sections';

export interface DraftFigure {
	/** The outline's figure_id, or one made from the label. */
	id: string;
	label: string;
	caption: string;
	/** The whole figure environment, as it goes in the manuscript. */
	env: string;
	/** The graphic file, relative to the manuscript's folder. */
	file: string;
	origin: 'manuscript' | 'generated';
	materials: string[];
	/** The section it goes in (an index into the outline's sections). */
	section: number;
	/** What the outline wants it to show. */
	objective?: string;
	/** Generated figures: the script, relative to the project. */
	script?: string;
	/** Advisory checks of the saved plot, retained when the figure is reused. */
	runtimeNotes?: string[];
}

// ---------------------------------------------------------------------------
// The manuscript's own figures

/** The text of the brace group starting at `open` (which must be "{"), and where it ends. */
function braceGroup(text: string, open: number): { inner: string; end: number } | undefined {
	if (text[open] !== '{') {
		return undefined;
	}
	let depth = 0;
	for (let k = open; k < text.length; k++) {
		if (text[k] === '{' && text[k - 1] !== '\\') {
			depth++;
		} else if (text[k] === '}' && text[k - 1] !== '\\') {
			depth--;
			if (depth === 0) {
				return { inner: text.slice(open + 1, k), end: k + 1 };
			}
		}
	}
	return undefined;
}

/** A command's first argument, e.g. the caption in \caption[short]{long}. */
export function commandArgument(text: string, command: string): string | undefined {
	const m = new RegExp(`\\\\${command}\\*?\\s*(\\[[^\\]]*\\])?\\s*(?=\\{)`).exec(text);
	return m ? braceGroup(text, m.index + m[0].length)?.inner : undefined;
}

const comments = (tex: string) => tex.replace(/(^|[^\\])%.*$/gm, '$1');

/** The figure's graphic file and, for \generatedfigure, the notebook that makes it. */
function graphicOf(env: string): { file: string; notebook?: string } | undefined {
	const gen = /\\generatedfigure\s*\{([^}]+)\}\s*\{([^}]+)\}/.exec(env);
	if (gen) {
		return { file: gen[1].trim(), notebook: gen[2].trim() };
	}
	const inc = /\\includegraphics\s*(\[[^\]]*\])?\s*\{([^}]+)\}/.exec(env);
	return inc ? { file: inc[2].trim() } : undefined;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/**
 * The figure environments in a manuscript's text (comments ignored), each
 * with its graphic, caption and label. `sourceOf` names the notebook or
 * script that makes a graphic file, when known.
 */
export function manuscriptFigures(
	main: string,
	materials: Materials,
	sourceOf: (file: string) => string | undefined = () => undefined,
	/** Whether a notebook's code names a material's file (it writes it). */
	writes: (notebook: string, materialSource: string) => boolean = () => false,
): Omit<DraftFigure, 'section'>[] {
	const text = comments(main);
	const out: Omit<DraftFigure, 'section'>[] = [];
	// Which notebook makes each generated file the manuscript inputs: \generated{file}{notebook}.
	const madeBy = [...text.matchAll(/\\generated\s*\{([^}]+)\}\s*\{([^}]+)\}/g)].map((m) => ({ file: m[1].trim(), notebook: m[2].trim() }));
	const same = (a: string, b: string) => a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);
	const materialsOf = (notebook: string) =>
		materials.items
			.filter((i) => i.kind !== 'paper' && (same(i.source, notebook) || madeBy.some((g) => same(g.notebook, notebook) && same(i.source, g.file)) || (i.kind === 'result' && writes(notebook, i.source))))
			.map((i) => i.id);
	for (const m of text.matchAll(/\\begin\{(figure\*?)\}[\s\S]*?\\end\{\1\}/g)) {
		let env = m[0];
		const graphic = graphicOf(env);
		if (!graphic) {
			continue;
		}
		const caption = commandArgument(env, 'caption')?.trim() ?? '';
		let label = commandArgument(env, 'label')?.trim();
		if (!label) {
			// A label anywhere after the caption refers to it; just before \end is simplest.
			label = `fig:${slug(graphic.file.replace(/^.*\//, '').replace(/\.[a-z]+$/i, ''))}`;
			env = env.replace(/\\end\{(figure\*?)\}$/, `  \\label{${label}}\n\\end{$1}`);
		}
		const source = graphic.notebook ?? sourceOf(graphic.file);
		const ids = source ? materialsOf(source) : [];
		out.push({ id: label.replace(/^fig:/, 'fig_').replace(/[^a-zA-Z0-9_]+/g, '_'), label, caption, env, file: graphic.file, origin: 'manuscript', materials: ids });
	}
	return out;
}

/** The project's notebooks and Python scripts (project-relative, forward slashes), skipping hidden, build and tool folders. */
export function projectNotebooks(root: string, depth = 3): string[] {
	const found: string[] = [];
	const walk = (dir: string, level: number) => {
		let entries: fs.Dirent[];
		try {
			entries = fs.readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of entries) {
			if (/^(\.|node_modules$|__pycache__$|lake-packages$)/.test(e.name)) {
				continue;
			}
			const p = path.join(dir, e.name);
			if (e.isDirectory()) {
				if (level < depth) {
					walk(p, level + 1);
				}
			} else if (/\.(ipynb|py)$/.test(e.name)) {
				found.push(path.relative(root, p).split(path.sep).join('/'));
			}
		}
	};
	walk(root, 0);
	return found.sort();
}

// ---------------------------------------------------------------------------
// Matching the outline's figures to the manuscript's, and placing them

/** The section a figure belongs in: the first body section that uses one of its materials. */
export function figureSection(outline: Outline, materials: string[]): number {
	const body = outline.sections.map((_, i) => i).filter((i) => !isFraming(outline, i));
	const hit = body.find((i) => outline.sections[i].uses.some((u) => materials.includes(u)));
	return hit ?? body[0] ?? 0;
}

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}/g) ?? []);
const overlap = (a: string, b: string) => {
	const wa = words(a);
	return [...words(b)].filter((w) => wa.has(w)).length;
};

/**
 * Each outline figure is matched, one to one, to a manuscript figure from
 * the same materials (the closest caption wins); the manuscript's figures
 * are all kept. Returns the figures to use and the outline figures still to make.
 */
export function planFigures(outline: Outline, existing: Omit<DraftFigure, 'section'>[]): { figures: DraftFigure[]; toMake: Outline['figures']; notes: string[] } {
	const notes: string[] = [];
	const claimed = new Map<number, Outline['figures'][number]>();
	const toMake: Outline['figures'] = [];
	for (const f of outline.figures) {
		const candidates = existing.map((e, i) => ({ e, i })).filter(({ e, i }) => !claimed.has(i) && e.materials.some((m) => f.materials.includes(m)));
		candidates.sort((a, b) => overlap(f.objective, b.e.caption) - overlap(f.objective, a.e.caption));
		if (candidates.length) {
			claimed.set(candidates[0].i, f);
			notes.push(`The outline's ${f.figure_id} is the manuscript's ${candidates[0].e.label} (${candidates[0].e.file}).`);
		} else {
			toMake.push(f);
		}
	}
	const figures = existing.map((e, i) => {
		const f = claimed.get(i);
		const materials = [...new Set([...e.materials, ...(f?.materials ?? [])])];
		return { ...e, materials, objective: f?.objective, section: figureSection(outline, materials) };
	});
	for (const e of existing) {
		if (!e.materials.length) {
			notes.push(`${e.label} (${e.file}): no material makes it, so it goes in the first section that presents results; move it if it belongs elsewhere.`);
		}
	}
	return { figures, toMake, notes };
}

/** A generated figure's environment. */
export function figureEnv(file: string, caption: string, label: string): string {
	return `\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=0.7\\linewidth]{${file}}\n  \\caption{${caption}}\n  \\label{${label}}\n\\end{figure}`;
}

/** The figures part of a section's prompt. */
export function figuresPrompt(figures: DraftFigure[], index: number): string[] {
	if (!figures.length) {
		return [];
	}
	const here = figures.filter((f) => f.section === index);
	const parts = ['', '## Figures'];
	if (here.length) {
		parts.push('', 'TheoremDesk places these figures in this section; refer to each in the text with Figure~\\ref{<label>} where it supports what you say, and describe only what its caption says it shows:', ...here.map((f) => `- ${f.label}: ${f.caption || f.objective || '(no caption)'}`));
	}
	const others = figures.filter((f) => f.section !== index);
	if (others.length) {
		parts.push('', 'Figures in other sections, which you may refer to with Figure~\\ref{<label>}:', ...others.map((f) => `- ${f.label}: ${f.caption || f.objective || ''}`));
	}
	parts.push('', 'Never write a figure environment or \\includegraphics yourself.');
	return parts;
}

const refersTo = (tex: string, label: string) => new RegExp(`\\\\(c|C|auto)?ref\\{${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\}`).test(tex);

/** This section's figures that its text doesn't refer to with \ref. */
export function unreferencedFigures(tex: string, figures: DraftFigure[], index: number): DraftFigure[] {
	return figures.filter((f) => f.section === index && !refersTo(tex, f.label));
}

/**
 * Put this section's figures in it: each after the first paragraph that
 * refers to it, else at the end. A figure environment the model wrote is
 * removed, or replaced by TheoremDesk's when it has a known label, so a
 * figure's path and environment are always right.
 */
export function placeFigures(tex: string, figures: DraftFigure[], index: number): { tex: string; changes: string[] } {
	const changes: string[] = [];
	const byLabel = new Map(figures.map((f) => [f.label, f]));
	let out = tex.replace(/\n?\\begin\{(figure\*?)\}[\s\S]*?\\end\{\1\}\n?/g, (env) => {
		const label = commandArgument(env, 'label')?.trim();
		const known = label ? byLabel.get(label) : undefined;
		if (known && known.section === index) {
			return `\n${known.env}\n`;
		}
		changes.push(known ? `Removed a copy of ${label}: it goes in another section.` : `Removed a figure the model wrote${label ? ` (${label})` : ''}: only the project's figures are used.`);
		return '\n';
	});
	for (const f of figures.filter((g) => g.section === index)) {
		if (out.includes(`\\label{${f.label}}`)) {
			continue;
		}
		const paragraphs = out.split(/\n[ \t]*\n/);
		const at = paragraphs.findIndex((p) => refersTo(p, f.label));
		if (at >= 0) {
			paragraphs.splice(at + 1, 0, f.env);
			out = paragraphs.join('\n\n');
		} else {
			out = `${out.replace(/\s*$/, '')}\n\n${f.env}`;
			changes.push(`${f.label} is placed at the end of the section: the text doesn't refer to it yet.`);
		}
	}
	return { tex: out.replace(/\n{3,}/g, '\n\n').replace(/\s+$/, ''), changes };
}

// ---------------------------------------------------------------------------
// Making a figure: the script

export const FIGURE_SYSTEM = `You write a short Python script that draws one figure for a mathematics or physics paper with Matplotlib, from the project's materials.

RULES:
1. Plot only what the materials give: their formulas, parameter values and data. Compute curves from the formulas with NumPy or SciPy (for instance scipy.special or scipy.integrate). Never invent data points, measurements or values.
2. Use the parameter values the materials state. Where they state none, use dimensionless units (for instance m = k = 1) and say so in the caption.
3. The variable OUT is already set to the output file: save the figure once with plt.savefig(OUT, bbox_inches="tight"). Don't call plt.show(), don't write or read any other file, and don't use the network.
4. It must finish in a few seconds. Prefer a closed-form formula from the materials (for instance an elliptic integral) to integrating equations of motion; when you must integrate, use few curves (at most about 20) and short time spans. No loops over thousands of points calling a solver.
5. Only numpy, scipy and matplotlib. figsize=(6, 4). Label both axes, with symbols in $...$ and units where they have them; a legend when there is more than one curve; no title (the caption says what it shows).
6. Answer with one \`\`\`python code block, then one line: "Caption: " and one or two sentences saying what the figure shows and how it was computed, without "Figure 1" and with numbers only from the materials.`;

/** The prompt for one figure. */
export function figureMessages(outline: Outline, materials: Materials, figure: Outline['figures'][number]): ChatMessage[] {
	const own = materials.items.filter((m) => figure.materials.includes(m.id) && m.kind !== 'paper');
	const results = outline.results.filter((r) => r.materials.some((m) => figure.materials.includes(m)));
	const parts = [
		`# Paper: ${outline.title}`,
		'',
		outline.summary,
		'',
		`## The figure: ${figure.figure_id}`,
		'',
		figure.objective,
		'',
		'## Its materials',
		'',
		...(own.length ? own.map((m) => `${materialBlock(m, 6000)}\n`) : ['(none named: use only the results below)']),
	];
	if (results.length) {
		parts.push('', '## Results these materials support', '', ...results.map((r) => `- ${r.label}: ${r.statement}`));
	}
	parts.push('', 'Write the script now.');
	return [
		{ role: 'system', content: FIGURE_SYSTEM },
		{ role: 'user', content: parts.join('\n') },
	];
}

/** The script and caption from a reply. */
/** Only locate quoted strings when recovering a trailing metadata line. */
function hasUnclosedPythonString(text: string): boolean {
	let quote = '';
	for (let i = 0; i < text.length; i++) {
		if (quote) {
			if (text[i] === '\\') { i++; }
			else if (text.startsWith(quote, i)) { i += quote.length - 1; quote = ''; }
		} else if (text[i] === '#') {
			while (i < text.length && text[i] !== '\n') { i++; }
		} else if (text[i] === '"' || text[i] === "'") {
			quote = text.startsWith(text[i].repeat(3), i) ? text[i].repeat(3) : text[i];
			i += quote.length - 1;
		}
	}
	return Boolean(quote);
}

export function extractFigure(reply: string): { code: string; caption: string } {
	const fence = /```(?:python|py)?[ \t]*\r?\n([\s\S]*?)(```|$)/i.exec(reply);
	let code = (fence?.[1] ?? '').replace(/\r\n/g, '\n').trim();
	const readCaption = (text: string) => (/^[ \t*]*caption[ \t*]*:[ \t*]*(.+)$/im.exec(text)?.[1] ?? '').replace(/\*+$/, '').trim();
	let caption = readCaption(reply.replace(/```[\s\S]*?```/g, ''));
	if (fence && !fence[2]) {
		// An omitted closing fence must not turn the caption into Python code.
		// Keep literal Caption: text inside strings, and leave real syntax errors
		// to the existing Python execution/one-repair path.
		caption = readCaption(reply.slice(0, fence.index));
		const trailing = /(?:^|\n)[ \t*]*caption[ \t*]*:[ \t*]*(.+?)[ \t]*(?:\n[ \t]*)*$/i.exec(code);
		if (trailing && !hasUnclosedPythonString(code.slice(0, trailing.index))) {
			caption = trailing[1].replace(/\*+$/, '').trim();
			code = code.slice(0, trailing.index).trim();
		}
	}
	return { code, caption };
}

const RISKY: [RegExp, string][] = [
	[/\b(subprocess|os\.system|os\.popen|os\.remove|os\.unlink|shutil|socket|requests|urllib|http\.client)\b/, 'runs programs, deletes files or uses the network'],
	[/\bopen\s*\(|\.to_csv\(|np\.save|\bwrite\(/, 'writes or reads files'],
	[/\b(exec|eval|__import__)\s*\(/, 'runs code it builds'],
];

// Style and layout keywords whose numbers aren't data.
const STYLE = /\b(figsize|dpi|alpha|lw|linewidth|ms|markersize|fontsize|labelsize|width|height|pad|wspace|hspace|zorder|s|size|bbox_to_anchor|loc|ncol|frameon|framealpha|linestyle|ls|capsize|elinewidth|shrink|aspect)\s*=\s*\(?[-+0-9.eE, ]+\)?/g;

/**
 * What the author should know about a script before running it: anything
 * risky it does, and numbers that come from nowhere in the materials.
 */
export function checkFigureScript(code: string, known: number[]): { warnings: string[]; notes: string[] } {
	const warnings = RISKY.filter(([re]) => re.test(code)).map(([, what]) => `It ${what}: check it before running.`);
	const notes: string[] = [];
	if (!/savefig\s*\(\s*OUT\b/.test(code)) {
		notes.push("It doesn't save to OUT; TheoremDesk saves the current figure there after it runs.");
	}
	const data = code
		.split('\n')
		// Layout, not data: style keywords, axis limits and ticks, and where text goes.
		.map((l) => l.replace(/#.*$/, '').replace(STYLE, '').replace(/\.(set_)?[xy]lim\([^)]*\)|\.(set_)?[xy]ticks\([^)]*\)|\.(text|annotate)\(\s*[-+0-9.eE]+(\s*,\s*[-+0-9.eE]+(?![\w.]))?/g, ''))
		.join('\n')
		.replace(/(["'])(?:\\.|(?!\1).)*\1/g, '');
	const odd = [...new Set(numbersIn(data))].filter((n) => !Number.isInteger(n) && !knownNumber(n, known) && ![0.5, 0.25, 0.75, 0.1, 0.01, 0.001, 1e-3, 1e-6, 1e-8, 1e-9, 1e-10, 1e-12].includes(Math.abs(n)));
	if (odd.length) {
		notes.push(`Numbers not in the materials: ${odd.join(', ')}. Check where they come from.`);
	}
	return { warnings, notes };
}

/** The script as it runs: OUT set, a headless backend, and the figure saved if the script didn't. */
export function runnableScript(code: string, out: string): string {
	return [
		'import os',
		'import matplotlib',
		'matplotlib.use("Agg")',
		`OUT = ${JSON.stringify(out)}`,
		'os.makedirs(os.path.dirname(OUT) or ".", exist_ok=True)',
		// Every save goes to OUT, whatever file name the script gives: it must write nothing else.
		'import matplotlib.figure as _mfig',
		'_save = _mfig.Figure.savefig',
		'_saved = []',
		'def _save_to_out(self, *args, **kwargs):',
		'    kwargs.pop("format", None)',
		'    result = _save(self, OUT, **kwargs)',
		'    _saved.append(self)',
		'    return result',
		'_mfig.Figure.savefig = _save_to_out',
		// Every figure made, so one closed or made without pyplot can still be saved.
		'_made = []',
		'_init = _mfig.Figure.__init__',
		'def _init_and_keep(self, *args, **kwargs):',
		'    _init(self, *args, **kwargs)',
		'    _made.append(self)',
		'_mfig.Figure.__init__ = _init_and_keep',
		'',
		// The script runs under its own file name, and an early sys.exit(0) doesn't skip the save below.
		`_code = compile(${JSON.stringify(code.replace(/^\s*plt\.show\(\s*\)\s*$/gm, ''))}, "figure_script.py", "exec")`,
		'try:',
		'    exec(_code, {"__name__": "__main__", "OUT": OUT})',
		'except SystemExit as _e:',
		'    if _e.code not in (None, 0):',
		'        raise',
		'',
		'if not os.path.exists(OUT):',
		'    _drawn = [f for f in _made if f.axes]',
		'    if _drawn:',
		'        _save_to_out(_drawn[-1], bbox_inches="tight")',
		'    else:',
		`        print(${JSON.stringify(NO_FIGURE)})`,
		'        raise SystemExit(1)',
		'',
		// Review only the figure actually saved, not discarded intermediate plots.
		// These checks are advisory and do not validate the underlying mathematics.
		'import numpy as _np',
		'_review = []',
		'for _fig in _saved[-1:]:',
		'    for _ax in _fig.axes:',
		'        for _line in _ax.lines:',
		'            if not _line.get_visible() or _line.get_alpha() == 0:',
		'                continue',
		'            try:',
		'                _xy = _line.get_xydata()',
		'                if not _xy.size:  # empty legend handles are intentional',
		'                    continue',
		'                _finite = _xy[_np.isfinite(_xy).all(axis=1)]',
		'                if not len(_finite):',
		'                    _review.append("A plotted series has no finite paired values; check its calculation.")',
		'                elif _ax.name == "rectilinear":',
		'                    _xlo, _xhi = sorted(_ax.get_xlim())',
		'                    _ylo, _yhi = sorted(_ax.get_ylim())',
		'                    if (_finite[:, 0].max() < _xlo or _finite[:, 0].min() > _xhi or _finite[:, 1].max() < _ylo or _finite[:, 1].min() > _yhi):',
		'                        _review.append("A plotted series lies entirely outside the axis limits; review the plot.")',
		'            except Exception:  # unsupported artists remain for author review',
		'                pass',
		'for _note in dict.fromkeys(_review):',
		'    print("TheoremDesk figure review: " + _note)',
		'',
	].join('\n');
}

/** Advisory diagnostics from the executed plot, kept in its existing report. */
export function figureRuntimeNotes(output: string): string[] {
	return [...new Set([...output.matchAll(/^TheoremDesk figure review: ([^\r\n]+)$/gm)].map((m) => m[1].trim()))].slice(0, 5);
}

/** What a script that ran but drew nothing is told. */
export const NO_FIGURE = 'TheoremDesk: the script ran without an error but drew no figure, so nothing was saved. Draw the plot when the script runs (not only inside a function that is never called, or under a condition that is false) and end with plt.savefig(OUT).';

export interface FigureScript {
	figure: Outline['figures'][number];
	code: string;
	caption: string;
	/** Things to check before running it. */
	warnings: string[];
	notes: string[];
}

/** The numbers a figure may use: its materials', the results' and the summary's. */
export function figureNumbers(outline: Outline, materials: Materials, figure: Outline['figures'][number]): number[] {
	const texts = [outline.summary, ...outline.results.map((r) => r.statement), ...materials.items.filter((m) => figure.materials.includes(m.id) && m.kind !== 'paper').map((m) => m.text), figure.objective];
	return numbersIn(texts.join('\n'));
}

/**
 * The model writes the script for a figure, or, given the error of a run
 * that failed, fixes it.
 */
export async function writeFigureScript(model: JsonModel, outline: Outline, materials: Materials, figure: Outline['figures'][number], failed?: { code: string; error: string }, signal?: AbortSignal): Promise<FigureScript> {
	const messages = figureMessages(outline, materials, figure);
	if (failed) {
		// A script that ran out of time has no error to fix: say what to change.
		const slow = /stopped after \d+ s/.test(failed.error);
		messages.push(
			{ role: 'assistant', content: `\`\`\`python\n${failed.code}\n\`\`\`` },
			{
				role: 'user',
				content: slow
					? `It was stopped after 2 minutes, unfinished: it computes far too much. Make it finish in a few seconds: use the closed-form formula from the materials instead of integrating if there is one, or integrate far fewer curves over shorter times. Answer with the whole script in one \`\`\`python code block, then the "Caption: " line.`
					: `Running it failed:\n\n${failed.error.slice(-2000)}\n\nFix the error and change nothing else. Answer with the whole script in one \`\`\`python code block, then the "Caption: " line.`,
			},
		);
	}
	const reply = await model.chat(messages, { temperature: 0.2, thinking: false, maxTokens: 2000, signal });
	const { code, caption } = extractFigure(reply.content);
	const known = figureNumbers(outline, materials, figure);
	const check = checkFigureScript(code, known);
	return { figure, code, caption: caption || figure.objective, warnings: code ? check.warnings : ['The model wrote no script.'], notes: check.notes };
}

/** A caption, checked as section text is: underscores escaped, numbers and Lean claims flagged. */
export function checkCaption(caption: string, known: number[], leanProven: boolean): { caption: string; notes: string[] } {
	const notes: string[] = [];
	// First: an unescaped % would comment out the rest (and the caption's closing brace).
	const text = escapeTextUnderscores(caption.replace(/\s+/g, ' ').replace(/^figure\s*\d*[:.]\s*/i, '').trim()).replace(/(^|[^\\])%/g, '$1\\%');
	const numbers = checkNumbers(text, known);
	if (numbers.changes.length) {
		// A comment would swallow the caption's closing brace: list them instead.
		notes.push(...numbers.changes.map((c) => `In the caption: ${c}`));
	}
	if (!leanProven && claimsLean(text)) {
		notes.push('The caption says something is proven in Lean, but no result is: check it.');
	}
	return { caption: text, notes };
}

/** A generated figure, ready to place. */
export function generatedFigure(outline: Outline, script: FigureScript, file: string, scriptPath: string, caption: string): DraftFigure {
	const label = `fig:${script.figure.figure_id.replace(/^fig_/, '')}`;
	return {
		id: script.figure.figure_id,
		label,
		caption,
		env: figureEnv(file, caption, label),
		file,
		origin: 'generated',
		materials: script.figure.materials,
		section: figureSection(outline, script.figure.materials),
		objective: script.figure.objective,
		script: scriptPath,
	};
}

/** figures.md: what was kept, made and placed, and what to check. */
export function figuresMarkdown(title: string, figures: DraftFigure[], outline: Outline, notes: string[], perFigure: Map<string, string[]>): string {
	const lines = [`# Figures for "${title}"`, '', 'TheoremDesk places each figure in its section when the sections are written.', ''];
	for (const f of figures) {
		lines.push(`## ${f.label} — ${f.origin === 'manuscript' ? 'from the manuscript' : 'made by TheoremDesk'}`, '', `- File: \`${f.file}\`${f.script ? `; script: \`${f.script}\`` : ''}`, `- Section: ${outline.sections[f.section]?.title ?? '?'}`, `- Caption: ${f.caption || '(none)'}`);
		for (const n of perFigure.get(f.id) ?? (Array.isArray(f.runtimeNotes) ? f.runtimeNotes.filter((n) => typeof n === 'string') : [])) {
			lines.push(`- ${n}`);
		}
		lines.push('');
	}
	if (notes.length) {
		lines.push('## Notes', '', ...notes.map((n) => `- ${n}`), '');
	}
	return lines.join('\n');
}
