# TheoremDesk core extension

Built into TheoremDesk. It adds:

- **TheoremDesk: New Research Project...** (also under File → New File...), which creates a project from a template in `templates/`.
- The **New Project Wizard** (below): define a project by choosing options and describing your research; TheoremDesk sets it up, finds the literature and fills the bibliography.
- The **Get started with TheoremDesk** walkthrough, opened on first launch.
- **Literature**: search across arXiv, INSPIRE-HEP, zbMATH Open, Crossref and OpenAlex, recommendations for the open project, Add to bibliography, and a literature MCP server for agents (see below).
- The **Environment** view (⊢ icon in the activity bar) and status bar item. They check Git, Python, Lean (elan), TeX and Windows long-path support, plus the open project's `.venv`, Lean version, prebuilt Mathlib and Lean build. Each problem has a one-click fix that runs in its own terminal. The checks live in `src/checks.ts` and don't use the VS Code API, so they're tested against a fake machine.
- Research defaults: basedpyright as the Python language server (`python.languageServer: None`).

## Bundled LaTeX builds

Fresh profiles use the **TheoremDesk (bundled)** LaTeX Workshop recipe. It delegates to TheoremDesk's existing compiler: bundled `pdflatex`, BibTeX when needed, and enough passes to resolve references. It needs no `latexmk` or Perl. The PDF is written beside the manuscript. Existing global recipe choices and custom commands are preserved, and a workspace's own recipe list/default takes precedence. The standard pdflatex and BibTeX entries point directly at the bundled binaries, so workspace recipes do not depend on the system PATH. For a custom output layout or engine, use an explicit project recipe.

## The New Project Wizard

**TheoremDesk: New Project Wizard** (also under File → New File..., and opened when TheoremDesk starts without a folder: `theoremdesk.wizard.showOnStartup`) defines a project in five steps and does the work:

1. **Project:** what you're starting (paper, Lean formalisation, computation, thesis, talk, report), the field, the journal you're aiming for (which sets the template and reference style), and the parts: a Lean project, notebooks, Git.
2. **Your research:** a few lines on what you study, what you want to find out, how, and in which setting. **Check my brief** has the AI judge whether that's specific enough to search with; if not, it asks up to three short questions, which you can answer or skip.
3. **Search plan:** the AI turns the brief into a working title, keywords and 3 to 5 searches, one per part of the brief (object, method, question, related results). Everything is editable, and the sources are preset for the field: INSPIRE for high-energy physics, zbMATH for mathematics.
4. **Papers:** every search runs on every chosen source. The results are merged, ranked by meaning against your brief (local embedding model), and the AI reads the abstracts of the 15 closest. It rates each from 3 (on your topic) to 0 (not relevant) with a one-line reason. Papers rated 2 or 3 are ticked; change the ticks, or add papers you know by arXiv ID or DOI.
5. **Create:** the project folder, with:
   - `manuscript/` from the chosen template, with the brief as a comment in the abstract, the reading list in `references.bib` (INSPIRE's own entries where it has them) and listed with `\nocite` until you cite each one, and the journal's reference style;
   - `lean/` with Physlib (physics) or Mathlib (mathematics), pinned to the bundled Lean;
   - `notebooks/01_start.ipynb`, a `README.md` with the brief, the search plan and the reading list with `\cite` keys, and `.theoremdesk/project.json`.

   The project opens, the chosen papers are read into the Library in the background, and the agent offers to draft the introduction from the reading list (as an edit you review).

**How the prompts keep a small local model reliable.** Each AI step has one job and a short list of numbered rules. It gets a worked example, and runs at temperature 0.2 without the slow step-by-step thinking. Its answer must be JSON matching a schema, which llama.cpp enforces while the model writes.

Every answer is then checked:
- **Retry once:** an unusable answer is retried once, with the reason it was rejected.
- **Allowed values only:** arXiv categories must come from the field's list.
- **No invented papers:** a paper the plan says you named is dropped unless its words appear in your brief.
- **Every paper rated:** the relevance ratings must cover every paper exactly once.

Every step also works without the AI: the plan falls back to your brief's main terms, and papers are ranked by similarity alone.

On a laptop with integrated graphics, a run takes 5 to 7 minutes, most of it the relevance ratings. The AI steps use the model chosen for the agent: TheoremDesk Local, or an API.

## Draft the Paper (from PaperOrchestra)

**TheoremDesk: Draft the Paper** writes a first draft of the project's paper in stages, each saved in `.theoremdesk/draft/` for you to check and edit before the next. It adapts the pipeline of Google Research's [PaperOrchestra](https://github.com/google-research/paper-orchestra) (Apache-2.0; see `NOTICE`) to mathematics and physics, and uses TheoremDesk's own pieces throughout: its literature sources, Library, models, LaTeX, Python and Lean checks. Nothing of PaperOrchestra's is bundled.

Available now:

1. **Materials** (`materials.md`): what the paper can be written from, each with an ID the later stages must refer to:
   - the research brief (from the wizard, the README or the abstract);
   - your notes (`.theoremdesk/draft/notes.md`);
   - the Lean theorems and lemmas, each marked proven or not yet proven (a proof with `sorry` or `admit` is not a proof);
   - notebook outputs and `manuscript/generated/` results;
   - the bibliography.
2. **The outline** (`outline.md`, `outline.json`): sections with their points, every result the paper states with how it's supported (proven in Lean, computed, numerical, cited, argued, conjectured), the literature to search for, and the figures. TheoremDesk's checks then:
   - drop references to materials that don't exist;
   - mark a result "proven in Lean" only if a Lean proof without `sorry` states it, downgrading claims that aren't;
   - credit complete Lean proofs as proven;
   - remove papers your materials never name;
   - clean the search phrases.

   Everything corrected is listed at the end of the outline.

3. **The literature** (**Find the Literature**; `literature.md`, `citations.json`): the outline's searches run on TheoremDesk's sources, the ones suited to the project's field when the wizard made it, in groups: the introduction's foundations, then each cluster of related work.
   - **Ranking:** each group's results are ranked by meaning against what the group is for, and the model rates the 8 closest from 0 to 3 with a reason. Those rated 2 or 3 are proposed, up to 6 per group, and no paper appears in two groups.
   - **Named papers:** papers your materials name are looked up directly. Those not found are listed for you to add.
   - **Your existing papers:** papers already in the bibliography stay on the list.
   - **Cutoff:** `theoremdesk.draft.cutoffYear` leaves out newer papers.
   - **Review and apply:** you tick the papers you want in a list grouped by section. They then go into the manuscript's `.bib`, using INSPIRE's own entry where it has one and never adding a paper twice. `citations.json` records each paper's key, its abstract, and what it's cited for, for the writing stage. Optionally the papers are also read into the Library.

   Every paper on the list is a record a literature source returned, never one a model recalled. PaperOrchestra found papers through Gemini with Google Search and checked them with Semantic Scholar; TheoremDesk's sources do both here, so no Google or Semantic Scholar key is needed.

4. **The figures** (**Make the Figures**; `figures.md`, `figures.json`): the manuscript's own figures are kept as they are, with their graphics, captions and labels, and linked to the notebook that makes each one. Each figure the outline asks for is matched to one of them from the same materials. For each one none of them covers, the model writes a short Matplotlib script from that figure's materials: formulas and data only, never invented values. You approve the scripts before they run with TheoremDesk's Python, and can open them first. TheoremDesk warns about a script that would touch files, programs or the network, and lists numbers not in the materials. A script that fails is fixed once, and you approve it again. Each figure is saved in the manuscript's `figures/` folder, and its script in `.theoremdesk/draft/figures/`. PaperOrchestra draws figures with an image model and a vision critic; TheoremDesk plots with Matplotlib, so the figures are reproducible and drawn from the project's own formulas and data.

   After a successful run, the report flags line series with no finite paired values or entirely outside rectangular axis limits. These notes stay attached when you keep a figure, and the handoff directs you to review them. They do not establish numerical or mathematical correctness: inspect the script, plot and caption before using a result.

5. **The sections** (**Write the Sections**; `sections.md`, `sections/`): the model writes one section at a time, which suits the local model better than PaperOrchestra's whole paper in one go. Each call gets the paper's title, summary and section list; the section's purpose, points and materials in full; every result with how it's supported; the papers it may cite with their abstracts (the introduction's papers for the introduction, related work's for related work, otherwise all); and the opening of each section already written. Results are stated in theorem, proposition, lemma or conjecture environments labelled as in the outline, worded to match their support: formally verified in Lean (naming the Lean result), computed, numerical, or conjectured, and conjectures never get a proof. TheoremDesk's checks then:
   - remove citation keys that aren't on the reading list;
   - mark numbers that match nothing in the materials (by value, within 5%) with `% TheoremDesk: check this number`;
   - flag a proof of a conjectured result, and Lean wording when nothing is proven in Lean;
   - ask for the section again, once, if its environments or braces don't balance.

   TheoremDesk puts each figure in its section itself: the section that first uses its materials, after the paragraph that refers to it. The model only refers to figures with `\ref`, so it can't get a figure's path or environment wrong. A figure environment the model writes anyway is replaced or removed, and `graphicx` is added if the preamble lacks it.

   Each section is saved in `.theoremdesk/draft/sections/`, so a stopped run resumes where it left off, and you can edit a section before assembling. Then a short abstract is written, and the sections go into the manuscript: the preamble, title and author block and bibliography (with the wizard's `\nocite` list) are kept, and `amsthm` and theorem definitions are added if the preamble lacks them. The result is compiled in a copy of the manuscript folder; an error is sent back to the section it's in, at most twice per section. Finally the new manuscript opens as a diff to apply, which Ctrl+Z undoes. `sections.md` lists everything the checks changed or flagged. With the local model this takes roughly 20 to 30 minutes on a laptop.

Existing author sections and a nonempty abstract are kept unchanged when writing sections, including `\\generated{...}` text inputs. Sections absent from the outline are also retained. Once a generated section is manually edited, the whole section is treated as author text. **Rewrite All** rewrites generated sections only. If there is no ownership history (including older projects), existing sections are conservatively treated as author text. New sections are written from the outline; missing points in preserved sections remain for the author to address.

6. **Review and revise** (**Draft the Paper: Review and Revise**): review the current manuscript after applying the drafted sections. The selected drafting model scores originality, quality, clarity, significance, soundness, presentation, contribution and overall quality from 0 to 10, with a separate confidence score. It proposes small exact edits, using the gathered materials and citation map. TheoremDesk compiles each candidate in a temporary copy with its existing LaTeX tool and supplies the warnings as formatting feedback; it uses no vision model.

   At most three rounds run. A candidate is kept when its overall score rises, or, with overall unchanged, the other quality scores have a strictly positive net gain; confidence does not count as an improvement. Unchanged or lower scores stop the loop and retain the previous draft. A revision that changes author text, document setup, section headings, labels, figures or generated inputs is rejected, as is a candidate that fails to compile, increases compiler warnings or increases the evidence checks' warnings. These checks remain heuristic; scores are model assessments, not independent peer review or proof verification.

   Completed rounds are saved in `.theoremdesk/draft/review.json`, with feedback in `review.md` and the kept proposal in `reviewed.tex`. Cancellation leaves the manuscript untouched; run the command again to resume, or start again. A resume requires the same source, evidence, protected text and model. Very large drafts are refused explicitly rather than reviewed with silently truncated context. The final proposal opens in the usual diff: **Apply** saves it through the editor, and Ctrl+Z undoes the application. If you edit the manuscript during review, the proposal is saved and application is refused to protect your latest changes.

**The Draft panel** has its own document icon in the activity bar (**Draft the Paper: Open Draft Panel** from the command palette). Its six native rows show gathered materials, outline, literature, figures, sections and review. Click a stage to run it, or resume sections/review from their saved files; expand it to open its outputs or edit its JSON. Progress messages appear on the active stage, and a second stage cannot start while one is running. Corrupt files show a warning with recovery instructions, partial runs show what is saved, and a review of an older manuscript is marked for a fresh run. Refresh re-reads the files; reopening the project restores the same progress without an account or network connection.

The abstract is checked for unsupported proof wording as well as false Lean claims. Computed, numerical and conjectured results must retain that status. A claim triggers at most one rewrite, kept only if one claim count improves and neither gets worse; remaining claims are flagged in the checks. This wording check is heuristic, so the author still needs to review the abstract.

New conclusions are prompted as three substantive paragraphs (about 120 to 200 words): supported findings, scope/limitations, then grounded implications or open questions. A shorter ending shares the existing single rewrite attempt with result, Lean and figure-reference corrections; a longer retry cannot worsen those checks. The 2,000-token cap remains ample. A still-short ending is flagged for author review, and existing author-owned conclusions remain unchanged.

**Models.** Drafting works with TheoremDesk Local (Qwen3.5-9B): the outline takes a few minutes on a laptop. But writing a paper takes hours on a laptop, and a small model's prose and arguments are noticeably weaker. So when the local model is selected, TheoremDesk strongly recommends connecting Claude or ChatGPT first (`theoremdesk.draft.model`):

| Choice | How | Notes |
|---|---|---|
| Your Claude plan | Claude Code (`claude -p`) | Tools switched off (`--tools ""`), answers checked against a JSON schema (`--json-schema`), nothing saved |
| Your ChatGPT plan | Codex (`codex exec`) | Read-only sandbox, `--output-schema`, ephemeral |
| An API key | The agent's model: OpenAI, Anthropic or any OpenAI-compatible API | Chosen with the Agent's Model button |
| TheoremDesk Local | The bundled Qwen3.5-9B | Offline and free; slower and weaker |

Claude Code and Codex only answer: they can't change files or run commands for TheoremDesk. On Windows, an npm-installed agent's `.cmd` wrapper is read and its program run directly, so arguments such as JSON schemas pass exactly. `theoremdesk.draft.mode` switches the outline's instructions to machine-learning papers. That mode works, but only the mathematics and physics mode is quality-tested.

## Verifying proofs with several kernels

Lean files get a **Run** button with a dropdown. VS Code remembers the mode you last used:

| Mode | Runs | |
|---|---|---|
| Build Lean Project | `lake build` | Everyday compile. |
| Check with Lean Kernel | `lake check` | Sandboxed; Lean's kernel, standard axioms only. Fast. |
| Verify with All Kernels | `lake check --paranoid` | Sandboxed; Lean's kernel plus `leanchecker-paranoid`, `lean4lean`, `nanoda`, `con-leche` and `con-ron` must all accept. A proof that exploits a bug in one kernel is caught by the others. Slow: every kernel replays all the Mathlib declarations the project uses. |
| Check Proof Against Statement | `lake comparator --paranoid` | Pick a file whose theorems end in `sorry` (the statement) and a file that proves them (for example, the research agent's). Confirms the proof states exactly the same theorems, adds no axioms, and passes all six kernels. |

Results appear in the **Verification** view, with each kernel's verdict and the axioms used. If kernels disagree, the result says so.

The sandbox is `bwrap`, which needs Linux:

- **Linux:** runs directly; the Environment view installs `bubblewrap` if it's missing.
- **Windows:** runs in WSL2. `scripts/wsl-setup.sh` installs elan and `bwrap` in your WSL home folder without `sudo`. `scripts/wsl-verify.sh` copies the project into WSL's file system, keeping Linux build files apart from Windows ones, fetches Mathlib's prebuilt files, and runs the check there.
- **macOS:** not available yet.

The checks need Lean v4.35.0 or later, where `lake check` and `lake comparator` became part of Lean.

## Mutation testing: does the Lean code verify what you meant?

**Mutation Test This File** is the fifth mode of the Run button on Lean files. TheoremDesk makes small changes (mutants) to the open file and compiles each one with `lake env lean`, several at a time:

- **Definitions** (`def`, `abbrev`, `instance` bodies): `cos` ↔ `sin`, `min` ↔ `max`, `+` ↔ `-`, `*` ↔ `/`, `<`/`≤`/`>`/`≥`, `=` ↔ `≠`, `∧` ↔ `∨`, numbers ±1. Some theorem should stop compiling. If none does, no theorem constrains that part of the definition.
- **Theorem statements**, keeping each proof: dropping a hypothesis binder, plus the operators above. The proof should break. A survivor means the hypothesis is unused, or the conclusion says less than intended, or the hypotheses contradict each other.

Statement mutants that only make the statement weaker are skipped, because the old proof may still work by logic alone: a weaker conclusion (`<` → `≤`, `∧` → `∨`), a stronger hypothesis (`≤` → `<`), or a flipped hypothesis, which usually contradicts the others. Number changes can't be classed as stronger or weaker, so some of their survivors are noise.

Each mutant is **killed** (a proof broke), **survived**, **stillborn** (the mutant itself doesn't elaborate), or **timed out**. Survivors appear in the **Mutations** view and as warnings in the editor at the exact spot; click one to compare the mutant with your file. Theorems proved by `sorry` can't catch anything, so they're skipped and listed.

The file must compile first; build the project (`lake build`) before testing. Prior art: [Mutate.lean](https://github.com/jubnzv/Mutate.lean) (definitions; no licence, so not bundled), [Specmut](https://github.com/TylerRector/Specmut) and [lean-audit](https://github.com/Futlas/lean-audit) (statements).

## Literature: search, recommendations, Add to bibliography

Five free, public sources, none of which needs a key:

| Source | Covers | Brings |
|---|---|---|
| arXiv | Preprints in physics, mathematics, CS | Abstracts, categories, PDFs |
| INSPIRE-HEP | High-energy physics, gravitation, cosmology | The citation keys physicists use (`Maldacena:1997re`), INSPIRE's own BibTeX, citation counts |
| zbMATH Open | Mathematics | Reviews and summaries, MSC classes, journal details |
| Crossref | Every journal with DOIs (APS, Springer, Elsevier, IOP, AMS, ...) | Publication details |
| OpenAlex | All fields | Related works for recommendations, citation counts |

The **Literature** view (in the ⊢ sidebar):

- **Search Literature** asks every chosen source at once and merges the results: a paper found by several sources appears once, matched by DOI or arXiv ID, with its abstract from arXiv, its journal, volume and pages from INSPIRE, Crossref or zbMATH, and its INSPIRE key. Each paper shows which sources found it. Results alternate between sources, so no single source crowds out the rest. A source that's down is reported, and the others' results still show.
- **Choose Literature Sources** (the filter button) picks the sources; the choice is the `theoremdesk.literature.sources` setting.
- **Recommend Papers for This Project** reads the open manuscript (its title and abstract count most, then the text and the titles already in the `.bib`), searches the sources for its main terms, adds works OpenAlex relates to the papers already cited, ranks everything by text similarity (TF-IDF), and leaves out papers already in the bibliography.
- Hover a paper for its abstract, journal, identifiers and citation count; click to open it. **+** adds it to the project's `.bib` (asking which one if there are several, or offering to create `references.bib`) and puts `\cite{key}` on the clipboard. Papers already cited show a tick and their key, matched by arXiv ID or DOI.

The entry added is INSPIRE's own when INSPIRE has the paper (looked up by arXiv ID or DOI if it came from another source), so physics bibliographies get the standard keys. Otherwise a published paper is an `@article` with journal, volume, number, pages and DOI, keeping arXiv's `eprint`, `archivePrefix` and `primaryClass` when there's a preprint; a preprint alone is `@misc` in arXiv's recommended form. Accented names are converted to LaTeX so `pdflatex` handles them. The offline test compiles entries made from real records from all five sources with plain, unsrtnat, apsrev4-2, IEEEtran, naturemag, pnas2009 and amsplain.

Each source has its own rate limit, below what the service asks (arXiv one request every three seconds, INSPIRE 15 every five seconds), and requests identify themselves only as "TheoremDesk (literature search)". A recommendation sends a handful of the manuscript's most frequent words and the DOIs or arXiv IDs already in its `.bib`, never the manuscript.

The engine (`src/literature.ts`) merges records and writes BibTeX; each source (`src/sources.ts`) implements the `LiteratureSource` interface, so more can be added. Semantic Scholar was left out because it refuses requests without an API key.

### The literature MCP server

The same tools are an MCP server, `out/mcp/literatureServer.js` (stdio, no dependencies):

| Tool | Does |
|---|---|
| `search_literature` | Search all sources at once, merged (query, sources, max_results, sort: relevance, recent or cited) |
| `search_arxiv` | Search arXiv alone, with its own syntax (query, max_results, category, sort) |
| `recommend_papers` | Recommend papers for a `.tex` file or a description, skipping those in a `.bib` |
| `get_bibtex` | The BibTeX entry for an arXiv ID or DOI (INSPIRE's own entry when it has the paper) |
| `add_to_bibliography` | Add a paper, by arXiv ID or DOI, to a `.bib` file (once) and return the key to cite |

Inside TheoremDesk it's offered to agents automatically ("TheoremDesk Literature", with the sources chosen in the Literature view). Elsewhere, `THEOREMDESK_LITERATURE_SOURCES=arxiv,inspire,zbmath,crossref,openalex` picks them (default: all). Other agents can run it with TheoremDesk's own runtime, so no separate Node is needed; for example, in an MCP client's configuration:

```json
{
  "command": "C:\\path\\to\\TheoremDesk\\TheoremDesk.exe",
  "args": ["C:\\path\\to\\TheoremDesk\\resources\\app\\extensions\\theoremdesk.theoremdesk-core\\out\\mcp\\literatureServer.js"],
  "env": { "ELECTRON_RUN_AS_NODE": "1" }
}
```

## Local AI

TheoremDesk ships with its own AI that runs on your machine, offline and free:

| | Model | Size | Licence |
|---|---|---|---|
| Agent | Qwen3.5-9B (Q4_K_M) | 5.7 GB | Apache 2.0 |
| Literature database (embeddings) | Qwen3-Embedding-0.6B (Q8_0) | 0.6 GB | Apache 2.0 |
| Runtime | llama.cpp `llama-server` b12774 (v1.1.0), Vulkan + CPU | 40 MB | MIT |

Among models that fit a laptop, Qwen3.5-9B leads published maths and physics benchmarks: GPQA Diamond 81.7, HMMT 83, and 75% on a benchmark of PhD-qualifying-exam physics problems (arXiv 2503.21821), close to Gemma 4 31B at a third of the size.

- **When it runs:** each model starts the first time something needs it and stops after `theoremdesk.ai.idleMinutes` (default 15) unused, freeing its memory. The status bar shows what's running and on which device; click it to start, stop or switch models.
- **Hardware:** the Vulkan build uses any GPU (NVIDIA, AMD, Intel, including integrated graphics) and falls back to the CPU. As a guide, a Core Ultra 7 155U laptop with integrated graphics generates about 5 tokens a second with the 9B.
- **Smaller machines:** with less than 15 GB of memory, TheoremDesk offers Qwen3.5-4B once (3 GB, about twice as fast). **TheoremDesk: Download a Local AI Model** fetches it, resuming interrupted downloads and checking its SHA-256. Downloaded models live in TheoremDesk's data folder (`%LOCALAPPDATA%\TheoremDesk\models`), and **Choose the Local AI Model** switches between them.
- **Privacy:** each model server listens only on 127.0.0.1, on a random port, with a random key, so other programs on the machine can't use it. Nothing leaves the machine.

### The Library: your literature database

The **Library** view (in the ⊢ sidebar) holds papers read in full, on your machine, shared by all your projects:

- **Adding papers:** **+** in the Literature view adds a paper to your `.bib` and to the library (`theoremdesk.library.addCitedPapers`). **Add the Bibliography** reads every paper your `.bib` files cite by arXiv ID or DOI. **Add PDFs** takes local files. A paper's text comes from its free PDF (arXiv, or an open-access link), read with the bundled Python's `pypdf`; without one, its abstract is indexed instead, and the view says so.
- **Indexing:** the text is split into passages of about 1,200 characters at sentence ends, overlapping slightly. Each is embedded with Qwen3-Embedding-0.6B, together with the paper's title and abstract. On a laptop with integrated graphics a 20-page paper takes about 30 seconds.
- **Search the Library** finds passages by meaning, not keywords, at most three per paper, dropping passages far less relevant than the best. Picking one opens the paper at that page.
- **Ask the Library** answers a question with the local agent model from the closest passages only. Every claim cites its source by number, and the answer lists each source with its paper and page, linked. If the sources don't answer the question, the answer says so. An answer citing a source it wasn't given is flagged.

The library is stored in TheoremDesk's data folder (`library/`: `papers.json`, `chunks.jsonl`, `vectors.f32`), written atomically. Damaged files are set aside rather than silently lost.

### The Agent

The **Agent** view (in the ⊢ sidebar), or **TheoremDesk: Ask the Agent**, is a research assistant that works in your project. The answer streams in as it's written, with mathematics typeset (KaTeX, bundled, so it works offline), and each tool call appears as a card you can expand to see its result. It's told about the open file and any selected text (including unsaved changes). The chat is saved with the project (in its storage folder, after every turn) and comes back when you reopen it; **New** starts a fresh one.

| Tool | Does | Asks first |
|---|---|---|
| `search_literature` | Searches arXiv, INSPIRE-HEP, zbMATH Open, Crossref and OpenAlex | |
| `search_library` | Finds passages in your library, with paper and page | |
| `list_files`, `read_file` | Reads the project | |
| `add_to_bibliography` | Adds a paper to the `.bib` and returns its key | yes |
| `write_file`, `edit_file` | Creates or changes a file; you review it as a diff first | yes |
| `check_lean` | Compiles a Lean file (`lake env lean`); says plainly if it uses `sorry` | yes |
| `compile_latex` | Runs pdflatex (and bibtex) and returns the errors | yes |
| `run_python` | Runs Python with SymPy, NumPy and SciPy | yes |
| `run_command` | Runs a terminal command in the project (PowerShell on Windows, bash on Linux), e.g. `lake build` or `git status`; stops after 5 minutes | yes |

Every path must be inside the open project. Anything that changes files or runs code needs approval each time, or for the rest of the chat if you choose; the approval shows the exact code or command. Lean is included because Lean files can run arbitrary programs while they compile.

**Reviewing edits:** each change the agent proposes opens as a side-by-side diff (your file on the left, the proposed file on the right) with **Apply**, **Apply All in This Chat** or cancel. An applied change goes through the editor and is saved, and the file opens, so **Ctrl+Z** undoes it like your own typing.

**The model** (the Model button in the view):

- **TheoremDesk Local**, the default: the bundled Qwen3.5-9B, offline and free. On a laptop with integrated graphics, a task using three tools takes about a minute and a half.
- **OpenAI API**, **Anthropic API** (its OpenAI-compatible endpoint), or **another OpenAI-compatible API** (OpenRouter, Hugging Face, a server of your own), with your key. Keys are kept in the operating system's secure storage and sent only to that provider.
- **ChatGPT Plus/Pro** or **Claude Pro/Max**: these plans work through the providers' own agents, so TheoremDesk opens **Codex** or **Claude Code** in a terminal in your project, with its literature tools attached. Claude Code gets them for that session (`--mcp-config`). For Codex, TheoremDesk asks before running `codex mcp add theoremdesk-literature`, which changes Codex's settings. If the tool isn't installed, TheoremDesk links to its install page.

`theoremdesk.agent.thinking` lets the local model reason step by step before answering: better on hard problems, much slower on a laptop. `theoremdesk.agent.maxSteps` (default 12) limits how many model calls one message can make.

`src/llm.ts` starts the servers and is an OpenAI-compatible client (chat with tool calls, and embeddings), so a remote provider can be used the same way. The offline test (`tests/local_ai.js`) runs both models with the network cut: the agent must answer, and call a tool with valid arguments, and the embedding model must rank the relevant passage first.

## Developing

```bash
npm ci
npm test        # compile, then test the project generator against the real templates
```

`theoremdesk/build.sh` compiles this extension and installs it as a built-in extension. To update an existing build without rebuilding everything:

```bash
bash theoremdesk/build_local_extensions.sh VSCode-win32-x64/resources/app/extensions
```

## Templates

Each folder in `templates/` with a `template.json` is a template. Files are copied as they are, except that:

- `{{NAME}}` placeholders are filled from `template.json`'s `variables` and from `PROJECT_NAME` and `PROJECT_TITLE`;
- names starting with `dot-` are renamed to start with `.` (`dot-gitignore` → `.gitignore`).

Pinned versions, such as the Lean toolchain and Physlib release, live in `template.json`.
