# Inactive VSCodium workflows

These workflow files are preserved from the upstream build repository for
reference and future merges. They live outside `.github/workflows`, so
GitHub Actions does not run their builds, publishing or moderation jobs.

The active TheoremDesk check is
[`../workflows/theoremdesk-ci.yml`](../workflows/theoremdesk-ci.yml): pinned
Node.js, locked dependencies, compilation and unit tests on Linux, Windows
and macOS. It runs without model weights, accounts or signing credentials.
Full bundled-toolchain and in-app checks remain separate from this fast CI.

Do not move these inherited workflows back into the active directory to
release TheoremDesk; their branding, repositories and publishing flow are
VSCodium-specific.
