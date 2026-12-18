# Literature evaluation on pinned paper excerpts

## Scope

[Manifest](tests/papers.json) version 1 has 25 public arXiv papers. Two passages per paper were selected before the run, one opening or abstract region and one body page. The Windows run uses 50 excerpts plus 25 title-only metadata rows. Retrieval scores count only the target excerpts as evidence. No full-paper performance claim follows. Short descriptive labels are index titles, never citation metadata. [Source metadata](tests/paper_sources.json) records arXiv titles, observed versions and rights links. Twenty-one records list arXiv's nonexclusive distribution licence, three CC BY 4.0 and one CC BY-NC-SA 3.0. The arXiv licence is not permission to redistribute papers. No PDFs, extracted passages, model responses or weights are tracked. Use these data locally where authorised.

Each paper has an arXiv ID, URL, PDF SHA-256 and evidence entries. Each entry pins a physical PDF page, start and end offsets in pypdf text (Python code points, end excluded), a section label and SHA-256 of the raw excerpt. The harness verifies the bytes and extraction before indexing. It retains physical page positions and uses the production normalizer. The source page can contain front matter as well as the abstract. Check original formulas visually. The training-free benchmark has 30 development and 24 held-out answerable questions, including four multi-source comparisons. Ten separate negatives test abstention. A question ID maps to a split, text, and zero or more gold arXiv-ID#page keys. Splits are by question. Some comparisons share a work with development questions. The set is frozen without tuning. Labels were drafted by the assistant from the extracted text. Independent human review is pending.

## Reproduction

Run from the repository root with locked core dependencies installed. TOOLS points to a built resources/tools directory. MODELS contains the two pinned GGUFs. PYTHON is the corresponding bundled Python with pypdf. CACHE is a private, ignored local path. Use the corresponding PowerShell environment syntax on Windows.

```sh
(cd theoremdesk/extensions/theoremdesk-core && npm run compile)
CACHE=theoremdesk/.cache/research-papers
"$PYTHON" -I theoremdesk/tests/fetch_papers.py "$CACHE"
node theoremdesk/tests/measure_papers.js "$TOOLS" "$MODELS" "$CACHE" "$PYTHON" --answers > "$CACHE/result.json"
node theoremdesk/tests/paper_metrics.js "$CACHE/result.json"
```

Only the fetch step contacts arXiv. Skip it with a populated cache. Requests run sequentially with four seconds between papers. If the public endpoint has changed revision, supply a lawful copy matching the pinned hash. Do not rewrite the reference digest. Omit --answers for retrieval alone. Inference uses the packaged server on loopback with four CPU threads. SHA-256 is checked before each model starts. Query vectors are cached for paired timing. The first retrieval includes lazy initialization when applicable. RSS covers Node, excluding the separate model process. Each mode ranks ten candidates after its own retrieval and per-work cap. Component parameters and output checksums are in the receipt.

## Results

Windows x64 Core Ultra 7 155U, Qwen3-Embedding-0.6B Q8_0. Initial ingestion took 38.4 seconds. The active generation occupied 368,696 bytes excluding separate raw sources and old snapshots.

| Held-out answerable n=24 | MRR@10 | Passage recall@10 | Hit@10 | Binary nDCG@10 |
|---|---:|---:|---:|---:|
| Legacy dense | .9063 | 1 | 1 | .9102 |
| BM25 | .9167 | .9583 | .9583 | .9217 |
| Cosine | .9063 | 1 | 1 | .9102 |
| Hybrid | .9226 | 1 | 1 | .9330 |

Hybrid improved three reciprocal ranks, tied twenty and reduced one. The 1.64-point gain misses the five-point aim. A descriptive 10,000-draw paired question bootstrap gives approximately −8.6 to +10.4 points. Shared papers can make this interval too narrow. Single-excerpt matching and binary judgments can penalise other valid evidence. The synthetic model benchmark also showed a regression, so hybrid remains optional.

### Windows CPU receipt, 18 December 2026

The [second run](tests/paper_results_windows.json) included answer generation. Ingest took 50.394 s and unchanged reindexing took 801 ms. The generation digest and all 256 ranked result checksums matched the retrieval-only run. Node RSS at measurement was 78,553,088 bytes. With cached query embeddings, warm p95 retrieval took 1.22 ms legacy, 0.58 ms BM25, 1.47 ms cosine and 1.91 ms hybrid. These timings exclude query embedding and generation.

The initial six-excerpt chat attempt timed out on question 56 after 180 s. The recorded retry uses default retrieval, three excerpts, Qwen3.5-9B Q4_K_M on CPU, a 128-token ceiling and a 90 s timeout. The harness exited 1 and preserved the timeout on question 6. Five of eight positive questions returned structurally cited answers, each referencing at least one labelled page. Two were unverified. All eight distinct per-answer references in the five cited answers resolved to supplied evidence. All ten negatives returned insufficient evidence, including two with no retrieved evidence. Median request time was 33.837 s and p95 was 90.015 s including timeout. This small selected sample spans both splits. It does not measure claim support or certify release quality.

Run `node theoremdesk/tests/paper_metrics.js theoremdesk/tests/paper_results_windows.json` to reproduce the paired comparison and answer counts without models or network access. The local review file contains source material and answers. Only use the redacted receipt for sharing.

## Review protocol

Set TD_LOCAL_REVIEW to a new file in the ignored cache before running --answers for a private JSONL review copy. Never upload it. For each item compare the cited excerpt and original physical page with each atomic claim. Mark supported, contradicted, unsupported or ambiguous. Check derivations separately, verify quotes, note OCR loss and flag claims with no citation. Count support as supported material claims divided by all material claims and separately report ambiguity. For negative questions count explicit abstentions only, retaining timeouts as failures. Do not substitute a parser pass or match to a gold page for semantic support. Validate all held-out labels with a domain reviewer before using the dataset for acceptance. Add a new split before revising retrieval parameters.

