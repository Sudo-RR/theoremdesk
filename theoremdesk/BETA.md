# Research beta engineering notes

Baseline bef6f32 on master, 17 December 2026. From extensions/theoremdesk-core run npm test then node scripts/evaluate.js legacy. test/fixtures/legacy.json freezes ordered paper and page pairs from Library.search before algorithm changes. Four synthetic single-page positives and one negative, synthetic five-dimensional vectors, MRR@10 0.6607 and passage recall@10 1.0. This is a regression fixture, with no evidence of scientific quality or actual inference.

## Paths and boundaries

* literature.ts and sources.ts discover metadata. wizard.ts screens it. Explicit import feeds library.ts. Restrict local passage search before ranking, inspect numbered sources in rag.ts, and review bibliography and manuscript changes separately from online discovery. No automatic upload of evidence.
* latex.ts hosts the gallery. generator.ts substitutes first-party templates only. Keep personal bytes separate. refstyle.ts manages journal choices. provision.ts and latexRecipe.ts connect LaTeX Workshop 10.20.0 to the shared compiler with explicit recipe precedence. Existing TESTING.md records 22 templates and six installed Windows checks. Remote editing needs a separate optional extension.
* theoremdesk-ci runs three OS jobs on push. Native tools, preview and mounted macOS package checks are manual. The prior unsigned arm64 preview has 17 mounted checks, without Mac inference. A new package needs fresh checks.

## Reuse plan

Reviewed Sudo-RR/PhysRAG 9f19e8e (Apache-2.0), registry, dense prototype, lookup docs, dense store/update/models and lookup quality. Independently implement generation activation, exact input reuse, hash checks and ordered gold comparisons in TypeScript to keep the existing Node runtime. No upstream code, model, registry or Lean corpus copied. Retain CPU exact search until measured scale justifies more. Reranking gains need separate held-out evidence.

## Optional remote projects

Use Connect to Overleaf and review the publisher in Extensions before installing. [Open VSX 0.15.9](https://open-vsx.org/api/overleaf-workshop/overleaf-workshop/0.15.9) declares VS Code ^1.80.0, publisher overleaf-workshop and the [upstream repository](https://github.com/overleaf-workshop/Overleaf-Workshop). Its manifest contributes the overleaf-workshop Activity Bar container. No private API, bundling or modification. Treat upstream as AGPL-3.0 and review licensing and source obligations before any redistribution. Never install both namespaces.

Select the server in that view, authenticate there and open a disposable project. Upstream documents session-cookie login for some servers. This gives the extension account access. Storage security is unverified. Prefer ZIP if uncomfortable. Never put credentials in chat, files or logs. Sign out in the extension and revoke sessions at the server. Retry expired login there. Remote edits affect collaborators. Back up both copies before sync and compare conflicts manually. For independent local work download the source ZIP or use [eligible Overleaf Git](https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization/git-integration) with system credential management. Review diffs and staged files before upload. Keep AI data outside the checkout.

Live gate open on Windows and Mac. Test fresh branded install, server login, two-client convergence, remote compilation, PDF and SyncTeX, concurrent conflicts, disconnect/reconnect, revocation, local export/build and disabled/uninstalled operation. No authorised test session supplied.

## Personal templates

New LaTeX Document → Browse Overleaf Gallery → create a project and download its source. Import a ZIP or folder, pick the actual root, review exclusions and save. My Templates keeps independent personal snapshots under templates-v1 in account data. Choose Use to create an independent folder. Review TeX, styles and assets before trusting or building. Open Source reveals managed files. Edit copies only. A changed digest blocks use and removal. Import permits 2,000 entries, 100 MiB and a limited source/asset allowlist. Check excluded dependencies manually. Never share a project without checking its contents and licence.

## Native compiler matrix

Local LaTeX opens the shared compiler selector and Workshop commands. Select the actual root file first. The bundled recipe reads .theoremdesk-tex.json beside it. External recipes remain user controlled. Use the compiler log to identify missing packages, repair from a verified distribution or configure a compatible external toolchain. No automatic installs. TeX runs with account privileges, with shell escape disabled in our recipe and bounded per-pass timeout/output. Only build reviewed trusted projects. ZIP export uses the snapshot allowlist. Review the entire workspace before sharing, particularly PDF and data files.

Windows x64, TinyTeX-1 v2026.11, node scripts/qualify_tex.js with the bundled bin/windows folder. Timings include multipass compilation, with SyncTeX output checked on disk. One failing case yields exit 1.

| Case | Clean ms | Repeat ms |
|---|---:|---:|
| Linked article | 538 | 350 |
| BibTeX | 749 | 908 |
| biblatex + Biber | missing style and executable | blocked |
| XeLaTeX Latin accents | 4259 | 970 |
| LuaLaTeX | 6250 | 2071 |
| Beamer/TikZ | 2977 | 3147 |

Pending live preview navigation, error recovery across editor restarts, font matrix, custom output directories, optional verified package packs, macOS/Linux and server comparison. The six small probes are smoke tests. Measure paper-scale projects separately.

## Library storage

Account library/generation-N contains immutable metadata, chunk lines and float32 rows. A writer validates counts and nonzero finite vectors, flushes data and a SHA-256 manifest, then renames its private stage into the next number. A competing writer fails and reloads instead of overwriting. Readers validate the latest complete snapshot and retry older ones on corruption. The root v1 files stay intact. Use Rebuild Library Embeddings for unknown v1 or changed model pins. Exact input reuse applies within a compatible generation. The fingerprint records model file/pin, query instruction and preprocessing, with dimension stored separately.

Raw pages and managed PDFs live under sources by content hash. As of 6f9b470, publishing a new source requires hard links on the library filesystem. Use a local filesystem supporting them, such as NTFS or APFS. Unsupported filesystems can fail at ingest. A concurrent writer may reuse a published source only after hash verification. Replacements keep older evidence in prior generations. Removal unlists a paper, so historical files still occupy space and contain private data. No automatic pruning yet. Back up account data before maintenance. Checksums detect accidental corruption and do not authenticate hostile local writers. Large synchronous snapshot writes and power-loss durability still need stress testing. PDF fetch permits a limited HTTPS host list without redirects, 64 MiB, 30 seconds. Use an authorised local download for other hosts. pypdf runs isolated with time and output bounds but no OS sandbox. Scans and complex equations need visual review.

## Retrieval experiment

The default retains legacy dense ranking on measured quality. Lexical fallback works without compatible embeddings. SearchOptions also exposes dense cosine, BM25 (k1 1.2, b 0.75) and hybrid. Hybrid fuses 40 candidates per channel by sum of weight/(60+rank), unit weights, cap three per work, exact-text and same-page overlap suppression. Scores describe ordering only. Technical tokens retain sl(2), AdS/CFT and equation numbers. Scope applies to candidates before fusion.

Run node scripts/measure.js TOOLS_DIRECTORY MODEL_DIRECTORY after compiling. Uses existing verified Qwen3-Embedding-0.6B Q8_0 and llama.cpp CPU. See test/fixtures/windows-cpu.json for pin, hardware, timings, per-query rank and ordered-result hashes. scripts/research_fixture.js contains 25 original synthetic one-page notes, two questions per page, plus 10 negatives. Query IDs 0–29 and 50–54 are development. IDs 30–49 and 55–59 are held out. Each positive has one gold document number and physical page 1. Negatives are excluded from ranking metrics. No answer evaluation inferred. Windows ingestion took 12.032 s. Retrieval uses cached query embeddings.

| Mode | Held MRR@10 | Passage recall and hit@10 | Binary nDCG@10 |
|---|---:|---:|---:|
| Legacy | 1 | 1 | 1 |
| Lexical | .800 | .850 | .813 |
| Cosine | 1 | 1 | 1 |
| Hybrid | .975 | 1 | .982 |

Hybrid misses the non-regression gate. No tuning on these results. The miniature synthetic-vector regression is separately reproducible with node scripts/evaluate.js MODE. Its MRR rises from .661 to 1 with hybrid. Neither dataset supports scientific conclusions. The separate paper experiment adds page judgments and abstention probes. Graded relevance and human support labels remain necessary before claiming research quality.

Run node scripts/scale.js 10000 and repeat with 100000. Windows Core Ultra 7 155U, synthetic 1024-dimensional one-hot vectors, short passages, hybrid, 20 warm requests excluding embedding. Cold 165/1128 ms, warm p50 17.6/142.1 ms, p95 28.1/253.0 ms and Node RSS 154/784 MB respectively. Real full-length passages and macOS remain unmeasured.

See the [pinned paper evaluation](PAPER_BENCHMARK.md) for a second comparison on real excerpts, including answer timeouts and the human review protocol.

## Inspect and cite

Place the cursor in a trusted local manuscript. Search Library or Ask Library → choose all, selected papers or matching bibliography identifiers → select retrieval mode. Lexical search skips model startup. Ask uses local chat. Select a source for the extracted snippet, source kind and physical PDF page. Page fragments depend on the OS viewer. For records with an identifier, choose Propose Citation, select an existing project bibliography and review both diffs. Changes remain in the editor for save or undo. Local PDFs without identifiers need metadata matching first. Source text is untrusted. No active Markdown in the answer, no chat tools in Ask Library. General agent library search is local only. Remote agent turns require explicit approval, including history and tool outputs. Start a fresh chat to avoid sharing previous results.

Answers are experimental. Cited means structural checks passed. Compare every claim to the source. Validation checks numbered references and exact double-quoted excerpts, flags unsupported formats, and cannot establish entailment. Windows node scripts/answer_smoke.js TOOLS_DIRECTORY MODEL_DIRECTORY used hash-verified Qwen3.5-9B Q4_K_M CPU chat, lexical retrieval over one synthetic note with placeholder stored vectors. One Gaussian amplitude answer cited [1] in 11.094 s. The absent mass returned insufficient_evidence in 3.611 s. No general support or abstention rate follows from these probes.
