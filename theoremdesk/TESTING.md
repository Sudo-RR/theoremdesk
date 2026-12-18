# TheoremDesk test log

What TheoremDesk's tests cover, what each run found, what was fixed, what is still broken, and what hasn't been tested yet. Add a line to the log after every test run that matters, including the failures.

Last updated: 13 December 2026.

## 1. Where things stand

| Suite | Last result | Code it ran on | Notes |
|---|---|---|---|
| Unit tests | **213 / 213 pass** | Figure extraction/review fixes | TypeScript compilation passed; missing-fence caption recovery, quoted Python text and bounded diagnostic parsing added |
| Native AppImage | **17 / 17; native Lean executable; both local models pass** | `6e02566` packaging | Read-only first launch/editor checks, actual runtime invalid-pack rejection, model-server startup and native Lean build pass. Downloaded hash matches. Actual CPU chat/embedding inference passes locally in a network namespace using existing pins. Earlier dependency, compression and relocated-Lean failures are fixed. [Run](https://github.com/Sudo-RR/theoremdesk/actions/runs/49137502435) |
| Native classic snap | **17 / 17 pass** | `4f70a88` packaging, validated `b1f0520` payload | Actual hosted Ubuntu 24.04 install, read-only first launch/editor workflow, incomplete model-pack rejection and uninstall/account-data preservation pass. Downloaded snap matches its pinned receipt. [Run](https://github.com/Sudo-RR/theoremdesk/actions/runs/49132869960) |
| MSI lifecycle fixture | **Passed** | `1a1a5c3` | Real tiny MSI install, major upgrade, downgrade rejection, runtime-cache removal and account-data preservation on a disposable Windows runner, including a private font and complete dataset checks. [Run](https://github.com/Sudo-RR/theoremdesk/actions/runs/49167361008) |
| Full MSI payload/application | **61,082 files checked; 17 workflow + 6 wizard checks pass** | `1a1a5c3` packaging, frozen `7390cff` runtime | Baseline full extraction/SHA verification has zero mismatches; final 19 unchanged cabinets match that baseline byte-for-byte and all 10,404 files in three changed cabinets are freshly extracted/SHA-verified. All cabinet memberships/sizes and complete MSI table invariants pass. Both shipped launchers match tested sources; valid/incomplete offline pack tests return 0/1 in isolated account data. Native launcher supports spaces without changing PowerShell policy. Full app tested by extraction, not owner installation; full-size exhaustive ICE validation remains optional. |
| Hosted CI | **213 / 213 on each OS** | `1a1a5c3` | Compilation, twenty packaging tests (one POSIX-only skip on Windows) and Python bundle-audit tests pass, including a 40,000-file dataset fixture. [Run](https://github.com/Sudo-RR/theoremdesk/actions/runs/49167360977) |
| Offline test, Windows | **54 / 54 pass** | `7390cff`, frozen run W12 | Real local models, bundled toolchains, generated figure and section compilation. All frozen runtime hashes match after the run; bundled Lean remains usable. |
| Offline test, Linux (WSL) | **54 / 54 pass** | `7390cff`, frozen run L7 | Local CPU models, generated figure and body-section compilation. Outline 647 s, figure 235 s; section reported 5,915 s wall time across a host interruption. Section compiled; retained review note says an unreferenced existing figure was placed at the end. |
| Native Linux DEB offline suite | **54 / 54 pass** | Packaged `b1f0520` app, WSL Ubuntu 24.04 | Receipt verified; extracted package without OS installation; shipped importer verifies/reuses existing model pins in isolated account data. Actual packaged server confirmed. Network namespace blocked external access; real CPU models, generated figure and section compile pass. Outline 670 s, figure 393 s, section 626 s. Figure notes retain the generated `1.5` for author review and the automatic save fallback; section rewritten once to include both figure references. |
| In-app general test | **10 / 10 pass** | Installed per-user app, compiled extension overlay | Real local-model wizard review/search/rating, project creation with Git/Lean/BibTeX, agent reads, reviewed edit and Undo. Original run 8/10: inherited incomplete automation Git config and mixed-EOL test comparison; both test conditions corrected. |
| In-app saved chat | **2 / 2 pass** | Original installed per-user app | Reopened isolated profile restored nine messages, including both agent questions |
| In-app wizard creation | **4 / 4 pass** | Compiled extension overlay | Real local Git init and generated manuscript/Lean files, no model/network; reusable child-isolated launcher also passed |
| Installed per-user workflow | **15 / 15 pass** | Original installer at `77fb2e3` | Real installed Python/LaTeX and editor workflow, synthetic replies. Installed model SHA-256 values match pins; tool bundle unchanged after first launch except allowed Python cache. |
| Rebuilt per-user installer | **6 / 6 wizard; 17 / 17 workflow; clean uninstall** | `preview-de6a859`, frozen runtime `7390cff` | Actual installed extension matches every frozen core hash; both installed model hashes match pins and default model discovery succeeds. Existing-source migration preserves the source. Setup/uninstall exit 0. A post-setup cache sentinel and all app/model/registration files are removed without manual cleanup. |
| Rebuilt all-users installer | **6 / 6 wizard; 17 / 17 workflow; clean uninstall** | `preview-de6a859`, frozen runtime `7390cff` | Elevated setup/uninstall exit 0. Installed core/model hashes and shared model discovery pass; existing-source migration preserves its source. Program Files cache is read-only for the normal test process. App, ProgramData model files and HKLM entry removed, no manual cleanup/reboot. Owner cache still passes all four tool checks without repairs. |
| Installed all-users workflow | **15 / 15 pass after cache repair** | Original installer at `77fb2e3` | Program Files paths and shared ProgramData models. Initial extension-host crashes traced to creating a Lean junction during stale-cache migration; normal standalone bootstrap repaired the shared cache. |
| Installed all-users offline suite | **53 / 54** | Original installer at `77fb2e3` | All toolchains/templates, local models, outline and section compile passed. Figure failed twice: an unclosed model code fence left its Caption line in Python. Exact reply replay passes after extraction fix; current frozen Windows runtime passes 54/54 above. |
| Electron stale-cache regression | **6 / 6 wizard; 17 / 17 workflow** | Compiled fixes over installed executable | Owned temporary caches exercise both dangling and existing-source junctions. Migration preserves the previous source and repairs the link without terminating the extension host. No owner-cache mutation for these fixtures. |
| In-app phase 4 | **9 / 9 pass** | phase 4 working tree | Deterministic model replies, real bundled LaTeX, diff/apply/undo, declined/stale proposals, author-abstract guard and B4 preservation |
| In-app Draft panel | **12 / 12 pass** | phase 6 | Includes the phase 4 checks plus initial prerequisites, live progress/concurrency and saved-output state |
| In-app LaTeX Workshop | **6 / 6 pass** | B11 fix | Real packaged Electron compiler adapter, plain/BibTeX documents, invalid TeX and a workspace recipe override |
| In-app drafting workflow | **17 / 17 pass** | Current extension over installed all-users executable, stale-cache fixture | Prior workflow plus actual missing-data diagnostics in report/handoff and persistence through Keep Them; synthetic model replies, real Python/LaTeX/editor |
| Matplotlib runtime regression | **17 / 17 Windows; 17 / 17 WSL** | Figure review fix | Normal/closed/object figures, early exit, save redirection, real errors, Unicode, None/NaN values, clipping, legend handles, polar axes, discarded/hidden series and segments crossing limits |
| Bundle audit tests | **5 pass, 1 skip Windows; 6 pass WSL** | Workflow validation | Windows symlink creation needs privileges; WSL exercises actual symlinks. The scanner does not follow links and limits diagnostics. |
| Release packaging tests | **7 / 7 pass on each hosted OS** | Native preview preparation | Both Windows targets, model integrity and unsafe filenames; native offline import uses the existing verified copier/core data directory; separate mode downloads no weights and refuses existing GGUF files without deletion. |
| Linux package-hook regression | **10 / 10 packaging fixtures WSL; 9 pass, 1 POSIX skip Windows** | Linux metadata fix | Owned hooks replace inherited Microsoft repository/key and Copilot management. Isolated hook execution preserves another editor, signing key and user paper, and removes app-local cache. Initial candidates superseded and their artifact removed; corrected lifecycle checks pass below. |
| Native Linux package lifecycle | **17 / 17 raw and installed-DEB workflow; 4 / 4 installed-RPM wizard; clean removal** | `b1f0520` packaging | Corrected DEB/RPM install/uninstall, runtime-cache sentinels and foreign-file preservation pass on hosted Ubuntu. RPM tested with host dependencies and `--nodeps`; native Fedora QA remains separate. [Run](https://github.com/Sudo-RR/theoremdesk/actions/runs/49118806979) |
| Apple Silicon toolchain pins | **Five official digests verified** | macOS build preparation | Python, TinyTeX, elan, Lean and llama.cpp match published release SHA-256 metadata; all platforms share identical model pins. Downloaded llama archive hash and sibling executable/dylib layout checked; native coverage below. |
| Native Apple Silicon tools | **First launch, stable second launch, 22 / 22 templates pass** | `6a08539` | Real macOS arm64 runner bundles Python/TeX/Lean and checks Python scientific packages, Jupyter, Lean 4.36.0, TeX Live and system Git with dead proxies. No AI binaries, weights, inference or desktop package. [Run](https://github.com/Sudo-RR/theoremdesk/actions/runs/49094086449) |
| Apple Silicon desktop preview | **22 / 22 templates; 17 / 17 editor workflow; DMG built** | `d9d60e0` | Complete branded app with pinned tools and AI runtime, separate weights; synthetic replies only. Local downloaded DMG hash matches its receipt. Uses system Git; no native model inference or signing/notarization. [Build](https://github.com/Sudo-RR/theoremdesk/actions/runs/49108955056) |
| Mounted Mac package | **17 / 17 pass from read-only DMG** | Packaged `d9d60e0` app | Image digest/CRC verification, read-only mount at a path with spaces, packaged first-launch bootstrap and real Python/LaTeX/editor workflow pass; image detached afterward. No model weights or inference. [Run](https://github.com/Sudo-RR/theoremdesk/actions/runs/49110588039) |
| Native uninstall-cache fixture | **Pass** | App-local cache removal fix | Existing Inno compiler builds a tiny isolated installer using the actual cache rule. A runtime file created after setup is removed on uninstall; no models, shell integration or registry entry. |
| Windows preview installers | **Both compiled, installed and uninstalled** | Built extension at `77fb2e3` | User: 1,036,472,870 bytes; all-users: 1,036,472,445 bytes. Unsigned. Both silent installs and uninstallers exit 0; offline model hashes verified, no reboot. Test app folders, model files and registrations removed. Shared Lean links restored through normal bootstrap and all four tools pass. Current-source rebuild is running; superseded partial outputs discarded. |
| Local conclusion | **Passed**, 193 words, 78 s | B7 fix | Three paragraphs on first attempt; compiled with one small overfull box (1.56 pt) |
| Local complete small manuscript | **Compiled with new figure and abstract** | Lean-negation fix | Three generated sections, supplied four-point series, no notebooks. Resumed saved outputs after harness failures; final abstract/compile continuation 79 s, no Lean review flag or abstract changes. Five conservative proof-discussion flags remain. Not a clean one-shot run or a full research-paper quality assessment. |
| Local phase 4 smoke | **Passed, 3 rounds** | phase 4 working tree | Qwen3.5-9B on Intel Vulkan; two candidates kept, third rejected; 13 min 5 s |
| Live full draft (local model) | Run 7 compiled first time, with both manuscript figures in their own sections | `2fdec06` | One undefined section reference (B8, fixed since; not yet confirmed live) |

**Committed baseline:** phase 5 (`2fdec06`), B2/B8/B9/B10, B1 (`996fa8a`), phase 4/B4 (`489377f`) and the phase 6 Draft panel (`c1f33c8`). B7 and the B11 LaTeX Workshop default fix are included in this change.

**Phase 4:** review and revise, conservative author-section preservation (B4), tests and documentation are implemented; validation is recorded below.

**Phase 6:** the native Draft panel shows all six stages, live progress, saved artifacts and section/review resume. It uses the existing commands and editor theme. State is derived from local files when the project reopens.

## 2. The test suites

### 2.1 Unit tests

They run in seconds, with no model and no network: `npm test`, or `node --test test/*.test.js` in `extensions/theoremdesk-core` after `npx tsc -p .`.

| File | Tests | What it covers |
|---|---|---|
| `agent.test.js` | 14 | the agent loop and tools, including `edit_file`'s indentation-tolerant match |
| `checks.test.js` | 14 | Lean checks |
| `draft.test.js` | 7 | materials and outline (Draft the Paper, phase 1) |
| `draftLiterature.test.js` | 7 | the literature review (phase 2) |
| `draftSections.test.js` | 23 | the section prompt, extraction, the citation, number, proof, Lean, LaTeX, section-label and missing/restated-result checks; the rewrites; the abstract (including mixed evidence and rewrite acceptance); conclusion size and safe rewrite; assembly; compile-and-fix (phase 3) |
| `draftRefinement.test.js` | 17 | review schema and score comparisons, exact edit anchors, evidence/structure/author guards, compile and warning vetoes, three-round limit, cancellation, resume, context limits, preserved sections and their actual labels; a deliberately failed in-app check must fail the harness |
| `draftStatus.test.js` | 8 | panel prerequisites, native manifest/icon contracts, corrupt artifacts, matching section headers, changed outlines, stale/applied review checkpoints, partial rewrites despite an old proposal, and containment of manuscript paths |
| `draftWorkflow.test.js` | 3 | opening scripts before explicit execution approval, nonmodal editing follow-up, cancellation and declined execution |
| `draftFigures.test.js` | 6 | the manuscript's figures and their notebooks, matching and placement, the script prompt, its checks, save redirection, captions (phase 5) |
| `generator.test.js` | 5 | project templates |
| `kernels.test.js` | 6 | Lean kernel checks |
| `latex.test.js` | 8 | LaTeX helpers |
| `latexRecipe.test.js` | 4 | fresh-profile compiler recipe, explicit user choices, app-owned path refresh, bundled tool paths and preservation of other commands |
| `library.test.js` | 10 | the Library (full-text literature database) |
| `literature.test.js` | 10 | literature search and merging |
| `llm.test.js` | 9 | the local model client |
| `mcp.test.js` | 5 | the literature MCP server |
| `mutate.test.js` | 10 | mutation testing |
| `sources.test.js` | 14 | arXiv, INSPIRE-HEP, zbMATH Open, Crossref, OpenAlex parsing |
| `tools.test.js` | 7 | the bundled toolchain |
| `verification.test.js` | 10 | proof verification |
| `wizard.test.js` | 9 | the New Project Wizard |

### 2.2 Offline test (`test_offline.sh`, 54 checks)

This runs the built app's toolchain and local AI with the network cut: dead proxies on Windows, a network namespace on Linux. It takes about 20 minutes on Windows and 40 on Linux.

- Windows: `bash theoremdesk/test_offline.sh VSCode-win32-x64/resources`.
  - **Copy the compiled extension (`out/` and `package.json`) into `VSCode-win32-x64/resources/app/extensions/theoremdesk.theoremdesk-core` first.** Otherwise the test runs the old copy.
- Linux: the WSL command in `HANDOFF.md` §5. The Linux build has no extension of its own, so it uses the repo's `out/`.

What it checks:
- **Toolchain:** first launch, repair, Lean, Git, Python and its packages, the template's notebooks and manuscript, all 22 LaTeX templates, reference styles, and BibTeX from five sources.
- **Local AI:** the embedding model, the Library, the agent model and its tools, and the wizard.
- **Draft the Paper, with the local model:** an outline, a figure script run with the bundled Python, and a section that is written, checked and compiled with its figure.

### 2.3 In-app test (`tests/app/index.js`, about 10 minutes)

This drives the real app through `--extensionTestsPath`. It checks that the commands exist; that the agent edits a file through a diff the test approves, applies it, and undoes it; that the wizard works; and that a saved chat is restored. The command is in `HANDOFF.md` §5. It uses the local model.

### 2.4 Live full drafts

A Node script in the session scratchpad, `live_sections.js`, runs every Draft the Paper stage on the reference (Hamiltonian) project with the local model:
- materials and outline;
- figures (since run 6);
- every section and the abstract;
- assembly, then compile-and-fix.

It writes the draft, its PDF and the timings. A run takes 17–25 minutes on the development laptop (Core Ultra 7 155U, Qwen3.5-9B on an Intel GPU through Vulkan, about 5 tokens/s).

### 2.5 Phase 4: review and revise

- Unit tests: `draftRefinement.test.js`, included in the full unit suite.
- In-app integration: run the existing `--extensionTestsPath` harness with `TD_APP_TEST_MODE=refinement`, an empty scratch workspace and a fresh `--user-data-dir`; `TD_APP_TEST_OUT` names the result JSON. This mode uses deterministic model replies and the real bundled compiler/editor. It checks acceptance, reference resolution, diff/apply/undo, decline, a concurrent edit, author-owned abstract protection and B4 preservation. It does not test model quality.
- Local-model smoke: `node theoremdesk/tests/refinement_local.js theoremdesk/extensions/theoremdesk-core/out VSCode-win32-x64/resources`. This uses a small synthetic harmonic-oscillator manuscript, the bundled Qwen model and the existing compile tool; progress and the temporary result directory are printed. A valid run may reject all revisions. The model, compiler and guarded acceptance path are real; this is not a full-paper quality assessment.

The full 54-check offline suite and Linux tests have not been rerun for phase 4. Larger manuscripts, journal templates and cloud/plan models still need phase-4 coverage; use of the owner's plans still needs approval.

## 3. Results log

Newest first. "Found" is what the run turned up; "Fixed" says where the fix went.

| Run | Date | On | Result | Found | Fixed |
|---|---|---|---|---|---|
| Hosted CI 2 | 12 Dec | `c9689f0` | **202 / 202** on Linux, Windows and macOS; **0 skipped** | All three jobs installed locked dependencies, compiled and copied runtime assets, and passed the full unit suite. The same Windows probe case also passed under the installed WSL Node runtime (14/14 environment checks). [Run](https://github.com/Sudo-RR/theoremdesk/actions/runs/48998243873). | CI phase complete |
| Hosted CI 1 | 12 Dec | `6cd21c6` | Windows tests passed; Linux/macOS **201 / 202** | Both Unix runners exposed the same Windows MiKTeX simulation failure: the environment probe classified absolute Windows command paths using the host runner's path rules. The probe now uses the modeled environment's platform. Dependencies, compilation and all other tests passed on each runner. | CI portability fix |
| CI local check | 12 Dec | TheoremDesk CI setup | **202 / 202**, `npm run compile` passed | Workflow YAML parsed locally; Linux/Windows/macOS matrix, locked dependencies and read-only repository permission. Fifteen inherited VSCodium workflows moved outside the active workflow directory. GitHub Actions is enabled. Hosted validation follows the first push of the new workflow. | CI setup |
| B7/B11 | 12 Dec | B7/B11 fixes | **202 / 202 unit; 6 / 6 in-app** | Real LaTeX Workshop builds plain and cited documents using the same compiler as drafting; invalid TeX exits 1. The expanded workspace-override test initially failed on `spawn pdflatex ENOENT`, exposing late PATH propagation; default pdflatex/BibTeX tool entries now use absolute bundled paths. The final override test passed. Explicit global choices/custom commands remain untouched. | B7/B11 |
| Local conclusion | 12 Dec | B7 fix | **Passed**, 78 s | Qwen3.5-9B produced three paragraphs, 193 words on the first attempt. No false Lean claim; the combined manuscript compiled with one 1.56 pt overfull box. No extra rewrite was needed. Script: `tests/conclusion_local.js`. | B7 |
| Draft panel | 12 Dec | phase 6 | **196 / 196 unit; 12 / 12 in-app** | Native sidebar, artifact links, initial prerequisites, live stage progress, concurrent command prevention and persisted state. Render checks caught a clipped sixth row in the shared sidebar and an invalid dotted container ID; the new view now has its own valid native activity-bar container, with a manifest regression test. Final packaged-extension screenshot shows all six stages in the actual TheoremDesk theme. An unrelated LaTeX Workshop auto-build tried missing latexmk in the plain test workspace; recorded for the bug-fix phase, with auto-build disabled only in subsequent scratch profiles. No desktop control or cloud account used. | Phase 6 |
| Local review 2 | 12 Dec | final phase 4 review/compile logic | **Passed smoke**, 785 s | Real Qwen3.5-9B on Intel Vulkan, synthetic harmonic-oscillator draft. Three rounds: two candidates compiled and improved the quality sub-scores with overall unchanged at 5.5; the third did not improve scores and was rejected. Kept clarity 7→9, soundness 8→9, presentation 8→9; protected author text retained and final draft compiled. No avoidable first-pass reference warning or false contradiction about absent Lean proof in the baseline review. This validates the local control flow, not independent scientific quality. Later author-heading/EOL integration changes were verified by unit/in-app tests rather than rerunning inference. | — |
| Local review 1 | 12 Dec | phase 4, before final prompt/compiler fixes | **Passed smoke**, 377 s | Real Qwen3.5-9B on Intel Vulkan: baseline review, an exact-edit candidate, real LaTeX compile and re-review. Scores did not improve, so the original draft was retained. The reviewer falsely treated two statements about absent Lean formalisation as conflicting; the prompt now explicitly recognises computed/argued/cited evidence and compatible statements of no Lean proof. One-pass compilation without a bibliography produced an avoidable label warning; the existing compile tool now runs a second LaTeX pass there too. | Prompt clarified; compiler fixed; final verification recorded separately. |
| In-app phase 4 | 12 Dec | phase 4 working tree | **9 / 9** | Activated the development extension in temporary app profiles. Deterministic model replies drove the real review command and bundled LaTeX. Verified scoring/acceptance, reference resolution without a bibliography, an actual diff before apply, Ctrl+Z restoring the source, declining a proposal, the author-owned abstract guard, refusing to overwrite a concurrent author edit, and Write the Sections retaining the author's paragraph, abstract and generated input. Initial launch arguments were split by PowerShell, so that run did not enter test mode; corrected the arguments and ran the harness successfully (8/8), then added the abstract check and reran (9/9). No cloud plan or desktop control used. | B4 |
| Unit phase 4 | 12 Dec | phase 4 working tree | **189 / 189**, TypeScript compiled | 17 new focused tests cover the review/revision loop and conservative author ownership, including references to preserved headings with custom labels or no label. A deliberately failed in-app check rejects the test run, rather than silently exiting successfully. | — |
| Offline W10 (Windows) | 12 Dec | the B1 fix | **54 / 54** | Startup's unchanged-bundle scan took about 13 minutes; a separate native Python scan checked 60,839 entries in 40 s and found no changes. The original harness was left unchanged and passed. Local-model outline 375 s, figure 249 s, section 333 s; section compiled. Conjectured energy conservation was changed from a theorem/proof to a conjecture/heuristic argument. One figure reference remained missing and was noted; the figure script's 179.9 was flagged for author review (B6). No abstract is generated by this suite. | B1 unit coverage and broader offline regression pass; live abstract remains untested. |
| Unit B1 | 12 Dec | the B1 fix | **172 / 172**, TypeScript compiled | Proof wording for computed/conjectured results, mixed evidence, honest negations, a failed rewrite, and combined Lean/proof rewrite acceptance checked with fake models. The abstract caller still consumes `tex` and `changes`; no caller changes needed. | B1 |
| Offline W9 (Windows) | 2 Dec | the B10 fix | **54 / 54** | The figure script's first version failed and its one fix worked (599 s for the step; it saved with `plt.savefig('OUT')`, a string, which the redirect handles). The section first claimed a Lean proof and referred to neither figure; the one rewrite referred to both and was kept, and the Lean claim stays flagged. The conjecture was converted, and its proof became a heuristic argument. Every result's label was defined once. | — |
| Offline W8 (Windows) | 2 Dec | the B9 fix | **53 / 54** | The section step passed: every label defined once, the conjecture converted, and the rewrite added the missing `eq:pendulum_eom` and the figure reference. The model didn't repeat a result this time. **New bug B10:** the figure script ran cleanly but saved no figure, even after its one fix. | Recorded only, not fixed. |
| Offline W7 (Windows) | 2 Dec | the first B9 fix (repeated environments only) | **54 / 54** | The two results were still labelled twice: the second labels weren't on theorem environments (most likely on equations; the section wasn't kept). | The fix now also renames a result's label on equations; the test keeps the section. |
| Offline W6 (Windows) | 1 Dec | the B8 fix | **54 / 54** | Outline 327 s, 6 sections. The figure script ran (148 s); its numbers 1.5 and 0.0001 were flagged as not in the materials. The section first referred to neither figure; the one rewrite referred to both and was kept. The conjectured `thm:energy_conserved` was stated as a theorem and converted to a conjecture. **New bug B9:** `thm:pendulum_eom` and `thm:energy_conserved` were each stated twice in the section with the same label; noted, compiled. | Recorded only, not fixed. |
| Live 7 | 1 Dec | `2fdec06` | Compiled first time, **49.1 min** (slow because the Linux test ran at the same time: the outline alone took 944 s against 314 s in live 6) | (1) Both manuscript figures were linked to their materials and placed in their own sections, and the outline's planned figure was matched to the manuscript's `fig:pendulum`, so none was made. (2) Section 3 didn't refer to `fig:pendulum`; the B2 rewrite added the reference and was kept. (3) No stray files. (4) **New bug B8:** section 3 referred to `Section~\ref{sec:period_verification}`, a label no section has, so the PDF shows "??". (5) The conclusion was 5 lines (B7). | (1)–(3) confirm the `2fdec06` fixes. B8 is open. |
| Offline L5 (Linux) | 1 Dec | `2fdec06` | **54 / 54** | The figure script finished in time (403 s for the step, mostly the model). The section first referred to neither of its figures; the one rewrite referred to both and was kept. The rewrite still claimed a Lean proof, which stays flagged. | — |
| Live 6 | 29 Nov | phase 5, first version | Compiled first time, **24.7 min**; see below | (1) The manuscript's own figures were linked to no materials, because a notebook's results come in as the files it generates, not as the notebook. (2) The figure script saved to its own file name: TheoremDesk's fallback saved the figure correctly, but a stray `fig_drift_comparison.png` was left in the project folder. (3) The figure it made plotted just two numbers. (4) The number check flagged text positions and axis limits. | (1) Linked through `\generated{file}{notebook}` and the file names a notebook writes. (2) Every `savefig` now goes to `OUT`, whatever name the script gives, tested with the real bundled Python. (3) The outline's figure rule now asks for a curve or data series, never a few numbers. (4) Layout numbers are ignored. All uncommitted. |
| Offline W5 (Windows) | 29 Nov | phase 5, after the timeout fix | **54 / 54** | The figure script used the closed-form elliptic integral, as the new prompt asks; its first version failed, and the one fix worked. The section compiled with the figure placed. The model didn't refer to the figure in the text, so it was placed at the end of the section. | — |
| Offline L4 (Linux) | 29 Nov | phase 5, first version | **53 / 54** | The figure script integrated the equations for many amplitudes and ran past the 2-minute limit, twice: the fix request only said "stopped after 120 s". | The prompt now says scripts must finish in seconds and should prefer closed-form formulas; a timed-out script is told to compute less. Uncommitted. |
| Offline W4 (Windows) | 29 Nov | `2581419` | **53 / 53** | Conjectured energy conservation stated as a theorem was turned into a conjecture. | — |
| Live 5 | 29 Nov | `2581419`, before the `claimsLean` window change | Compiled first time, **19.9 min** | Every result was stated once with its label, the conjecture as a conjecture, and the abstract made no Lean claim. Three sections were rewritten once. One false flag: honest Lean wording in the conclusion. | The `claimsLean` window was widened to 80 characters, and every match in a line is checked (`2581419`). |
| Live 4 | 29 Nov | `78ceddd` | Compiled first time, **17.8 min** | A false Lean claim in the abstract. A conjecture given a "proof". The same result stated in two sections. | The abstract is rewritten once when it claims a Lean proof; a conjecture's proof becomes a heuristic argument; results already stated are listed for `\ref` (`2581419`). |
| Offline L3 (Linux) | 29 Nov | after the results-rewrite fix | **53 / 53** | One label defined twice in a section. | Now noted (`78ceddd`). |
| Offline L1, L2 (Linux) | 29 Nov | `85d4b0a` | **52 / 53**, twice | (1) bibtex failed on a draft that cites nothing yet. (2) Numerical results were left unlabelled. (3) Results were described in prose without their labels. | (1) `compile_latex` accepts "no \citation commands". (2) The prompt names the `result` environment. (3) The section is sent back once, naming what it left out (`78ceddd`). |
| Offline W3 (Windows) | 29 Nov | before the sync | 52 / 53 | **Test bug:** it ran the built app's stale extension copy, not the new code. | The copy step is documented in §2.2 and `HANDOFF.md`. |
| Live 3 | 29 Nov | phase 3, before the `78ceddd` fixes | Compiled first time, **16.8 min** | Numerical results were labelled once the prompt named `result`; a conjecture was put in a `theorem` environment. | It's now converted (`78ceddd`). |
| Offline W2 (Windows) | 28 Nov | phase 3 | 53 / 53 | — | — |
| Live 2 | 28 Nov | phase 3 | Compiled first time, 14.7 min | A label after `\end{theorem}` was missed; a bare `\ref` printed as a number; undefined references weren't reported. | All three fixed (`85d4b0a`). |
| Offline W1 (Windows) | 28 Nov | phase 3, first version | Failed twice | The test picked the conclusion; the model `\cite`d result labels; "Missing $" from bare underscores; `\cref` used without cleveref. | Body-section choice, cite→ref, underscore escaping, plain refs (`85d4b0a`). |
| Live 1 | 28 Nov | phase 3, first version | Didn't compile | **Assembly bug:** positions taken from comment-stripped text garbled the preamble. Theorems in the introduction, Lean overclaims, a runaway 221-line section, equation around align, invented environments. | All fixed (`85d4b0a`). |
| In-app | 28 Nov | after the `edit_file` fix | 10 / 10 | The first run was 8/10: the 9B copied `read_file`'s indentation into its edits, so nothing matched. | `looseReplace` (`85d4b0a`). |

**Live 6, the first full draft with figures:** it compiled first time, in **24.7 min**.

| Stage | Time | What happened |
|---|---|---|
| Outline | 314 s | — |
| Figures | 115 s | The manuscript's two figures were kept (in section 2, because of bug 1). One was made, `fig_drift_comparison`: its script ran first time, and TheoremDesk's fallback saved it because the script ignored `OUT`. |
| Sections | 15.7 min | Two were rewritten once: one for a Lean claim, one for a missing result and a Lean claim. Section 2 wrote its own figure environment anyway; TheoremDesk removed it and placed the real one. |
| Abstract | 108 s | — |
| Compile | seconds | All three figures are in the PDF. |

- Two figures weren't referred to in the text and were placed at the end of their section (B2, fixed in `2fdec06`).
- The conclusion came out at only 3 lines.

## 4. Known bugs and gaps, not fixed

| # | What | Effect | Plan |
|---|---|---|---|
| B3 | Honest Lean wording can still be flagged when the negation is more than 80 characters before the claim. | A false flag for the author to clear | Acceptable: flagging is the safe side |
| B5 | Rewrites add about 2 minutes per section with the local model. | Drafts take 17–25 min | Fine; faster with Claude or ChatGPT |
| B6 | The figure-script number check is heuristic. | Some false flags, and some invented constants can slip through | Keep the approval step; the author reads the script |

B2 (figures not referred to in the text) was fixed in `2fdec06`: a section that never refers to its own figure is sent back once. Live 7 and offline L5 confirmed it.

B7 is fixed for newly generated conclusions: three grounded paragraphs/120–200 words, with one combined rewrite when the ending has fewer than 120 words or three substantive paragraphs. The retry must not worsen Lean, missing-result or figure-reference checks. The existing 2,000-token cap was checked and retained. Persistent short endings are flagged; author-owned conclusions are preserved.

B11 (LaTeX Workshop's stock latexmk default, discovered in the phase 6 render check) is fixed for fresh profiles. A small adapter delegates to the existing compile tool through the packaged Electron executable in Node mode. It uses bundled pdflatex/BibTeX and handles documents with or without a bibliography. The standard first-recipe selector allows workspace recipe arrays to override the app recipe. Default pdflatex/BibTeX tool paths are absolute because Workshop's environment did not reliably inherit late PATH updates. Explicit global recipe settings and custom commands remain the user's choice. Real Windows app tests passed; macOS/Linux app integration remains to be verified.

B1 (unsupported proof wording in the abstract) is fixed in `996fa8a`. The prompt distinguishes proven, argued and cited results from computed, numerical and conjectured results. Unsupported proof claims trigger one combined rewrite with Lean claims; a retry is kept only when neither claim count increases and at least one decreases. Remaining claims are flagged. Mixed-evidence outlines use result-label and statement words to identify the subject conservatively, rather than letting one supported result license every claim. This is a wording heuristic, not semantic proof verification; paraphrases and negation scope can still cause false flags or missed claims. Unit tests use fake models; the offline suite exercises the wider drafting pipeline but does not write an abstract, so live abstract wording has not been confirmed.

B4 is fixed conservatively in the phase 4 working tree: existing author sections and a nonempty abstract are retained, including generated text inputs. Unmatched author sections are kept too. A generated section manually edited since the last applied draft becomes author-owned as a whole. Missing/corrupt ownership metadata treats all existing sections as author text. Automatic compile fixes skip author-owned sections; the author fixes errors there. Revision candidates cannot remove or alter the protected text. This preserves prose rather than blending rewritten versions into it, so missing outline points in an existing section may still need author work. The in-app phase 4 harness confirmed preservation with the real editor/compiler.

B8 (guessed section labels) was fixed after `5f9bb6b`: every section heading gets a `sec:<slug>` label, the prompt lists the labels, and a reference to a section label that doesn't exist is pointed at the section whose title it names, or flagged. Run on live 7's sections, it changed `sec:period_verification` to `sec:period-verification`. Not yet confirmed in a live run's PDF.

B9 (a result stated twice in one section, found by W6) was fixed after `206f90a`. A second theorem-like statement of a result in the same section is removed, with a proof right after it. If the result's label is also on an equation, or used elsewhere, the statement keeps it and the others are renamed `<label>-eq1`, `-eq2`. Both cases are noted for the author. The first version handled only repeated environments, and W7 showed that wasn't the case the model hit. In W8 the model didn't repeat a result, so the real-world case is covered only by the unit tests so far. The offline test now keeps the last section it wrote (`td-draft-section-last.tex` in the temp folder), so the next occurrence can be read.

B10 (a figure script that ran cleanly but saved no figure, found by W8) was fixed after `6417683`:
- Every figure a script makes is kept track of, so one it closed, or made without pyplot, is still saved.
- The script runs under its own name (`figure_script.py`), and an early `sys.exit(0)` no longer skips the save.
- A script that really draws nothing now fails with a clear reason, which goes to the model in the one fix request.

Checked with the bundled Python on nine kinds of script:
- A closed figure, a figure made without pyplot, an early `sys.exit(0)` and a save under another name all save the figure now.
- A plot inside a function that is never called fails with the reason.
- A script that raises an error, or exits with a non-zero code, still fails.
- Normal and Unicode scripts work as before.
- No stray files are left.

W8's script wasn't kept, so which of these cases it hit is unknown. The offline test now keeps the last figure script and its output (`td-draft-figure-last.py` in the temp folder). W9 passed.

## 5. Coverage checklist

Updated 13 December: the 17/17 workflow covers figure approval/editing, repair/decline, runtime notes, handoff, sections, apply/undo, interruption/resume, Rewrite All, journal templates and author figure/subfigure/Latin Unicode preservation. Both rebuilt Windows installers pass installed tests and clean uninstall. The earlier general local-model test and saved-chat restore results, including their source-versus-installed boundaries, are recorded above. Model inference stays local; ML and the parked milestones stay out of scope.

The complete local smoke first failed its blanket proof-warning assertion even though the manuscript compiled: the heuristic flags honest discussion about absent proofs too. Its fixture also lacked an abstract placeholder. After correcting those test assumptions, live abstracts exposed two genuine false-positive Lean warnings: "without formalization in Lean" and "nor has the relationship been proven in Lean". The narrow qualifier fix is covered alongside positive claims in later sentences; all 206 unit tests pass. The final resumed smoke retains five proof-review flags, records no Lean flag, and compiles the actual abstract with the saved sections and new figure. This is a small supplied-data example, not a broad paper-quality assessment.

Run `tests/full_draft_local.js <extension out> <resources>` with Node. `TD_FULL_DRAFT_RESUME` may point only at this harness's temporary project to reuse its saved outputs.

### Earlier checklist

The installed-app general run initially failed Git creation because a GUI child inherited `GIT_CONFIG_COUNT` but lost an empty credential configuration value from the automation launcher. Bundled Git works; a clean child environment fixes that test condition. `tests/run_app.ps1` isolates only the test child from these launcher variables and leaves the caller's environment unchanged. The Undo assertion now compares the original editor text rather than mixed-EOL file bytes. Separately, the Windows process environment aliases `Path` and `PATH`; the production provisioning code now removes old spellings before assigning the new value, with two additional unit tests. The successful general rerun used that compiled extension overlaid on the installed app, so it does not imply the existing installer contains the later source fixes.

Windows app tests can be launched with `./theoremdesk/tests/run_app.ps1 -AppRoot <built-or-installed-app> -Mode workflow`. Other modes include `general`, `wizard-create`, `refinement`, `latex`, and `restore`. The launcher reports a temporary TestRoot and results path. Use that TestRoot with `-Mode restore -TestRoot <root>` after a general test. Do not run real-model suites concurrently.

For a downloaded Linux DEB, `TD_NODE=/path/to/existing/node bash theoremdesk/tests/test_linux_package.sh <deb> <existing-pinned-model-pack>` verifies its adjacent checksum receipt, extracts into a fresh temporary fixture without system installation, imports/reuses checksum-verified local models in an isolated account-data directory, then runs the full offline suite against the packaged extension and runtime. Existing model sources are never edited; the fixture is retained for diagnostics. Run inference locally only.

Use `-ExtensionRoot <compiled-built-extension>` to test current extension code over an installed executable. `-StaleCache` creates a temporary elan home with a stale marker and dangling junction, without changing the owner's cache. The all-users app initially crashed with exit `-36861` before the harness started. Temporary activation markers isolated `fs.symlinkSync(..., 'junction')` in the Electron extension host; the call succeeded with the same executable in Node mode. The fix delegates Windows/Electron junction creation to `scripts/link_toolchain.js` through that existing runtime, awaits completion, and retains the copy fallback. Linked targets are unlinked rather than recursively removed. The native regression now passes, as does the complete workflow. Existing baseline installers predate this fix; current-source previews are being rebuilt.

The per-user uninstaller exited 0 and removed its new model files and HKCU registration, without requiring a reboot. It left runtime `resources/app/node-compile-cache` entries created after setup. The verified, test-owned app directory was then removed. `installer/theoremdesk.iss` now declares that app-local cache for uninstall deletion, leaving profile/project directories outside its scope. `tests/installer_cache.ps1` proved the rule with a native installer fixture. Existing preview assets predate this fix. The separately authorised all-users install is now running in administrative mode under a dedicated Program Files directory.

The all-users offline suite finished 53/54. Inspection proved its figure failure was extraction, not Python quoting or a model token-limit failure: the reply omitted its closing code fence and the trailing `Caption:` sentence was compiled as Python. Recovery now separates a trailing caption only outside quoted Python text. Replaying the exact captured script produced a 16,490-byte PDF. That model script also generated only missing numerical periods and clipped the finite comparison curve; successful execution did not establish scientific validity.

The saved-figure runner now reports line series with no finite paired data or entirely outside rectangular axis limits. These are advisory checks of the final saved figure, not a proof of numerical correctness. Empty legend handles, hidden/discarded series, polar coordinates and segments crossing the plot limits are covered against false positives. Notes appear in the existing figure report and handoff, persist with Keep Them, and are included in offline-test logs. The exact captured model replay now reports both observed defects. `tests/figure_runtime.js <extension out> <bundled Python>` passes all 17 cases on Windows and WSL. The full app workflow passes 17/17. No extra model repair round or token budget was added.

In rough order of importance:

1. **Mac native model inference:** tool/editor/DMG checks pass; actual model tests require a local Mac environment under the owner's local-only constraint.
2. **Release distribution:** MSI, AppImage and snap previews are built and checked. Signed publication, public hosting and production updates remain deferred under the owner's unsigned-preview choice.
3. **Human scientific review:** a person reviewing substantial generated manuscripts in the diff view; larger research-paper quality remains beyond the compiled small manuscript and synthetic preservation fixtures.
4. **Installer release qualification:** silent EXE lifecycles and the actual tiny MSI lifecycle fixture pass; full MSI application/payload checks use extraction. A full-size MSI install/uninstall on a clean Windows VM and manual setup-page navigation remain additional production qualification.
5. **Long and non-Latin projects:** broader material-budget and language coverage, beyond the Latin Unicode captions already tested. Native Fedora package qualification is also outstanding.

Paid-plan drafting tests are excluded by the owner's choice. ML QA, journal submission and preloaded Mathlib/Physlib remain out of scope or parked.

The existing-source regression reproduced a second failure in the old Electron migration: recursive junction removal emptied the previous Lean source. The committed unlink fix preserves its bin directory and sentinel (6/6 live wizard checks). Run with `tests/run_app.ps1 -StaleCache -PreviousToolchain existing`. The repository bundle was restored from the pinned, SHA-verified archive before W12; the complete 54/54 run and post-run Lean version check passed. Both rebuilt Windows installers now pass these migration and installed workflow checks; superseded partial outputs were discarded.

## Research beta baseline

17 December 2026, bef6f32 Windows npm test passed 213/213 with loopback enabled after sandbox EACCES. See [fixture and architecture](BETA.md).

## Integrated research preview

17 December 2026, c0fa4d2. [Core matrix](https://github.com/Sudo-RR/theoremdesk/actions/runs/50186705707) passed 223/223 on Windows, Ubuntu and macOS arm64. Packaging passed on all platforms with one POSIX-only Windows skip. Four snapshot tests ran on hosted macOS. Run npm test in extensions/theoremdesk-core and Python 3.12 with -B scripts/test_snapshots.py. An earlier macOS temporary path failure at fd81a2f was fixed in 6d71d23. Windows sandbox HTTP tests require loopback access.

Windows x64 local TinyTeX-1 v2026.11 compiled 22/22 first-party templates, also checked through the updated compiler. Five of six additional clean/repeat probes passed. The missing biblatex/Biber case failed. See [timings and research benchmarks](BETA.md). Windows run_app.ps1 with -Mode latex -StaleCache and the development extension on the existing branded binary passed six original checks and 10/10 after expansion. The editor briefly reported unresponsive during initialisation and the source checkout lacked its sibling packaged theme. The first expanded test compared CRLF to LF in the bibliography. Rechecking after newline normalisation confirmed both diffs, edit and manuscript undo. Approval is simulated.

Windows node theoremdesk/tests/research_smoke.js VSCode-win32-x64/resources theoremdesk/.cache/tools theoremdesk/extensions/theoremdesk-core passed with real CPU inference on a locally generated synthetic PDF. 1024 dimensions, 2348 ms embedding stage, 16744 ms chat stage including server startup, cited page 1, BibTeX resolution and last-good-PDF recovery. Model SHA-256 values were 06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439 and 03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8. This checks the source extension against actual Windows tools. No Mac inference, human citation evaluation, or live Overleaf login is implied. [Local Mac protocol](MAC_BETA.md).

## Follow-up verification on 18 December 2026

The [paper evaluation at bd884cf](PAPER_BENCHMARK.md) records four retrieval modes over 50 public paper excerpts and an 18-question CPU answer sample. The timed-out request is retained. Run `node --test theoremdesk/tests/papers.test.js` to check the manifest and results offline. Both checks passed locally. The core suite now passes 228/228 on Windows, including concurrent publication and failed writes. Publishing new source files requires hard-link support from 6f9b470 onward.

### Linux compiler coverage

Ubuntu 24.04 on WSL x86_64, Node 24.18.0, using the compiled extension at 3bee6cb. Stock TinyTeX-1 v2026.11 passed four cases. Beamer and biblatex were missing. For the second run, a fresh temporary extraction used a private HOME with its TeX binary directory first on PATH. Only that copy received packages, with signature verification. The installed application and shipping package policy were unchanged. CTAN changes over time. Recorded revisions for Beamer, PGF, biblatex and Biber were 80053, 79866, 81371 and 81398.

```sh
# Use only a disposable TinyTeX copy. TEXBIN points inside that copy.
"$TEXBIN/tlmgr" --verify-repo=all --repository https://mirror.ctan.org/systems/texlive/tlnet update --self
"$TEXBIN/tlmgr" --verify-repo=all --repository https://mirror.ctan.org/systems/texlive/tlnet install beamer pgf biblatex biber
node theoremdesk/extensions/theoremdesk-core/scripts/qualify_tex.js "$TEXBIN"
```

| Case | Stock clean / warm ms | With packages clean / warm ms |
|---|---:|---:|
| Multi-file pdfLaTeX | 469 / 367 | 121 / 123 |
| BibTeX | 564 / 566 | 223 / 187 |
| Biber | failed | 1775 / 1769 |
| XeLaTeX | 1157 / 772 | 492 / 440 |
| LuaLaTeX | 1731 / 1378 | 1292 / 1024 |
| Beamer with TikZ | failed | 1215 / 1013 |

All twelve builds in the expanded environment produced SyncTeX. The probes use filenames with spaces in a Unicode directory and check compiler output for unresolved references and missing characters. This measures compiler compatibility only. The environments and cache state differ, so timings cannot establish a speedup.
The [6c1bf33 matrix](https://github.com/Sudo-RR/theoremdesk/actions/runs/50289575763) passed on Windows, Ubuntu and Apple Silicon macOS with 228 core tests per platform. The macOS packaging suite passed 22 checks, seven snapshot tests and six read-only audit tests. The template harness also passed 22/22 locally on Windows with an explicit template root.

The subsequent export collision test interposes a competing file creation immediately before publication. The expanded snapshot suite passed 8/8 under Ubuntu 24.04 and seven with one symlink privilege skip locally on Windows. ZIP publication on macOS and Linux requires a destination filesystem with hard links. Export to a local filesystem and copy the completed ZIP if a removable destination lacks them.

The [d93a082 matrix](https://github.com/Sudo-RR/theoremdesk/actions/runs/50289816568) passed 228 core and eight snapshot tests on each OS. Ubuntu and macOS passed 22 packaging and six audit tests each. Hosted Windows passed 21 packaging and five audit tests with one skip in each suite. The [mounted Mac retry](https://github.com/Sudo-RR/theoremdesk/actions/runs/50289880847) on the c0fa4d2 DMG passed 17/17 editor workflow and 10/10 LaTeX checks, including a nested personal ZIP, simulated citation review, undo, BibTeX, compiler failure and workspace recipe precedence. See [image identity and remaining checks](RELEASING.md#internal-build-receipt-18-december-2026).
