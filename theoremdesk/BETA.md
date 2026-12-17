# Research beta engineering notes

Baseline bef6f32 on master, 17 December 2026. From extensions/theoremdesk-core run npm test then node scripts/evaluate.js legacy. test/fixtures/legacy.json freezes ordered paper and page pairs from Library.search before algorithm changes. Four synthetic single-page positives and one negative, synthetic five-dimensional vectors, MRR@10 0.6607 and passage recall@10 1.0. This is a regression fixture, with no evidence of scientific quality or actual inference.

## Paths and boundaries

* literature.ts and sources.ts discover metadata. wizard.ts screens it. Explicit import feeds library.ts. Restrict local passage search before ranking, inspect numbered sources in rag.ts, and review bibliography and manuscript changes separately from online discovery. No automatic upload of evidence.
* latex.ts hosts the gallery. generator.ts substitutes first-party templates only. Keep personal bytes separate. refstyle.ts manages journal choices. provision.ts and latexRecipe.ts connect LaTeX Workshop 10.20.0 to the shared compiler with explicit recipe precedence. Existing TESTING.md records 22 templates and six installed Windows checks. Remote editing needs a separate optional extension.
* theoremdesk-ci runs three OS jobs on push. Native tools, preview and mounted macOS package checks are manual. The prior unsigned arm64 preview has 17 mounted checks, without Mac inference. A new package needs fresh checks.

## Reuse plan

Reviewed Sudo-RR/PhysRAG 9f19e8e (Apache-2.0), registry, dense prototype, lookup docs, dense store/update/models and lookup quality. Independently implement generation activation, exact input reuse, hash checks and ordered gold comparisons in TypeScript to keep the existing Node runtime. No upstream code, model, registry or Lean corpus copied. Retain CPU exact search until measured scale justifies more. Reranking gains need separate held-out evidence.
