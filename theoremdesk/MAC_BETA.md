# Apple Silicon internal qualification

Use an ordinary, disposable non-admin account on an arm64 Mac with a desktop, persistent storage, system Git, a supported Node from ../.nvmrc, Python 3.12 and Bash 5 for the harness. A consenting tester or owner-controlled remote desktop with SSH from Windows is suitable. No rental is required for CI. Plan for the image, unpacked toolchain, model pack and scratch space. 16 GB RAM is a planning estimate. No minimum OS or Intel support has been established. Hosted core CI exercised macOS 26.7.3 arm64 at c0fa4d2.

## Install and inspect

1. Match the exact DMG and SHA-256 to the internal receipt in [RELEASING.md](RELEASING.md). Use shasum -a 256 on the downloaded file. Stop on any mismatch. The preview is unsigned. Record how Gatekeeper handles the quarantined download. If blocked, report it and wait for an approved signed artifact. Keep all system protections enabled.
2. If permitted, mount in Finder. Copy the app to your user Applications folder, eject, and open normally. Try a second launch and a path with spaces. Verify Git with git --version. If absent, have the machine owner install command-line tools. The editor needs no model for local TeX. Install the separate pinned pack through the supplied importer or explicitly download in the AI controls. Verify both hashes against tools/ai/models.json inside Resources. Report a corrupt or incomplete pack. Do not attach weights.
3. Personal data is under ~/Library/Application Support/TheoremDesk including library, templates-v1, models and runtime caches. Ensure the account can write there. Keep projects outside the application. Quit and remove just the app to uninstall. Back up data before upgrades. To erase account data separately, review that folder and remove only the intended data after backup. Old generations and managed PDFs retain removed records.

## Local qualification

From the checkout matching the candidate, run in the disposable account. Keep the mounted bundle read-only. Keep the model folder outside the checkout.

```sh
python3 theoremdesk/tests/qualify_mac.py "$DMG" "$SHA256" "$MODELS" --metal > receipt.json
```

The harness verifies the image, checks selected arm64 binaries, bootstrap twice, packaged editor fixtures, scientific Python and templates, then runs genuine local inference on an original synthetic PDF and compiles a cited manuscript. Model arguments point to a directory containing both GGUF files. It checks each hash before loading. The CPU run is mandatory. The optional GPU attempt records the backend detected from server diagnostics. Confirm Metal only with evidence of offloaded layers. Otherwise record fallback. Bad hashes, unsupported hosts and failed steps exit nonzero. The JSON contains hardware and model IDs but excludes manuscript content, paths and raw logs. The harness runs with isolated HOME and local proxy restrictions. Independently monitor outbound traffic or disconnect networking after acquisition. Proxy settings alone do not enforce isolation.

## Manual gates

- In Finder check default trust, launches, path case, Unicode and battery responsiveness. Exercise Python, a Jupyter cell, normal Lean project creation and lake build. Multi-kernel checking remains Linux or Windows with WSL2 only.
- Import a lawful multi-file gallery project with class, style, bibliography and figure. Choose its real root, create two independent copies and compare assets. Check the [compiler matrix](BETA.md), diagnostics, missing packages, last good PDF, live preview reload, outline, completions and SyncTeX both ways. Check a user recipe and external toolchain separately.
- Offline, index a real PDF. Cancel another import. Scope a query to the first paper, check the extracted page against the PDF, ask a question and review source support. A missing PDF requires reimport of the original. Try a scanned paper and an unanswerable question. Approve and undo both citation changes. Compile and inspect the bibliography and generated figure. Report timings, memory and any network activity. If startup fails check free memory, pins and server diagnostics and retry CPU.
- Restart and upgrade. Check chat state, models, template, library migration, cited revision and project files. Verify uninstall preservation. Follow the optional remote checklist in BETA.md only in an authorised disposable project. Never send private manuscript content, account cookies or credentials.
- After owner review of distribution status invite 3–5 consenting testers. Ask for chip, RAM, OS, artifact hash, receipt, steps, expected and actual result, timings and sanitised diagnostic excerpts. Keep identities with the owner. No telemetry or automatic uploads.

