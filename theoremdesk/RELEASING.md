# Release preparation

Validated current previews are in the ignored `assets/` tree:

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `TheoremDeskUserSetup-x64-1.143.17939-preview-de6a859.exe` | 1,036,555,197 | `4b841aa1f470c985f43841f8b3f71fcf4ab2a5555400719a83233c6c0ae137d6` |
| `TheoremDeskSetup-x64-1.143.17939-preview-de6a859.exe` | 1,036,554,321 | `484fd4d7fc2781502e361385426f84e14521b6ea8b87dee3444595b719eeba6e` |
| `TheoremDesk-darwin-arm64-1.143.17939-preview-d9d60e0.dmg` | 2,094,321,273 | `597ccdd50d4aa76a3f19785f7497b691cc5deb5de7fb7cacc47d25a5b8f3f3e5` |
| `theoremdesk_1.143.17939_amd64.deb` | 1,848,238,118 | `ff0db7db3737b8269d9b04391c292cc64093e6f048280d910260bf72ba174835` |
| `theoremdesk_1.143.17939-preview-4f70a88_amd64.snap` | 1,795,555,328 | `62b90a84d5c81bf5865bc4d9706db8b4bb9a91d494a9a4e1a7c8b9fea8c8a44b` |
| `TheoremDesk-x86_64-1.143.17939-preview-6e02566.AppImage` | 1,403,480,568 | `06ee81641580b30d52b5c6b76a313d0b9c6704065a546a1619f66b2f332f89ea` |
| `TheoremDesk-MSI-x64-1.143.17939-preview-1a1a5c3.zip` | 1,214,096,196 | `5d4c034a1c71e68850d50d5354fe0bbc6b59a7b4a6850c3e3920c28c719eb1ae` |

Both Windows previews contain frozen runtime `7390cff`: actual installed core
and model hashes match, six wizard/migration checks and 17 workflow checks pass
for each, and both uninstallers remove their test app, model files and registry
entry. A post-setup cache sentinel was removed by the per-user uninstaller;
the all-users app directory was read-only to the ordinary test process.
Both setups and uninstallers exit 0, with no reboot or manual cleanup.
The owner's existing tool cache still passes all four checks without repairs.

The Mac preview built a complete branded app, passed all 22 templates and 17
editor checks, then passed the packaged bootstrap and 17 editor checks again
from a verified read-only DMG. Its downloaded local hash matches the receipt.
Native AI inference remains untested; models stay separate. Native previews
currently require system Git. These are unsigned previews, not public releases.

The corrected Linux build at `b1f0520` produces DEB, RPM and a portable archive.
Hosted checks pass all 22 templates, 17 raw-app and 17 installed-DEB workflow
checks, and four installed-RPM wizard checks. Both package uninstallers remove
post-setup app cache while preserving the checked foreign-product files.
The RPM transaction was tested on Ubuntu with host dependencies and `--nodeps`,
not on a native Fedora installation. [Build and lifecycle checks](https://github.com/Sudo-RR/theoremdesk/actions/runs/49118806979).

The downloaded DEB also passes **54/54 offline checks locally in WSL Ubuntu
24.04**, including real CPU inference, retrieval, tools, generated figure and
section compilation. This uses the extracted package's extension and model
server with an isolated account-data directory and existing checksum-verified
model weights; no system installation or model download. Figure review retains
a note to verify the generated number `1.5` and notes that the runner saves the
figure when its script omits `OUT`. Passing execution checks does not certify
the mathematics. Local validation receipts are in `assets/native-linux-local-b1f0520/`.

The classic `core24` snap passes actual installation, native first launch,
all 17 editor checks from its read-only mount, rejection of an incomplete AI
pack, and uninstall while preserving the account-data sentinel. Its downloaded
local hash matches `SHA256SUMS`; receipts are in `assets/native-snap-4f70a88/`.
[Snap build and lifecycle validation](https://github.com/Sudo-RR/theoremdesk/actions/runs/49132869960).
This is a development-grade unsigned sideloadable preview, not a Snap Store
publication. No hosted model inference was used. Signing/public release remain
deferred by the owner's choice to continue unsigned previews.

The same installed snap also passes model-server startup and native Lean
compilation/execution, without model weights or inference on the hosted runner.
[Native runtime qualification](https://github.com/Sudo-RR/theoremdesk/actions/runs/49137241582).

The AppImage passes native model-server startup, Lean compilation/execution,
read-only first launch, all 17 editor checks and incomplete-pack rejection through
both its mounted launcher and actual extract-and-run runtime.
[AppImage build and checks](https://github.com/Sudo-RR/theoremdesk/actions/runs/49137502435).
The downloaded image matches its checksum. A local WSL network namespace then
passes actual CPU inference with both existing pinned models: 1,024-dimensional
embeddings and a short chat response. No model download or OS installation;
weights are hardlinked into isolated account data. Receipts are in
`assets/native-appimage-6e02566/`. Reproduce locally with:

```bash
TD_NODE=/path/to/node bash theoremdesk/tests/test_appimage_local.sh \
  /path/to/TheoremDesk.AppImage /path/to/existing/TheoremDesk-AI
```

This is a loader/inference smoke check, not a repeat of the complete 54-check
drafting suite.

AppImage dependency deployment preserves the official Lean toolchain layout.
Relocating its shared libraries caused the first read-only Lean check to fail;
the corrected image passes both startup and native compilation. Earlier NSS,
optional foreign/musl prebuild, WebKit and compression failures were corrected
before this preview was accepted.

## Windows MSI preview

The Windows MSI delivery ZIP contains the MSI, all 22 external cabinets,
checksums and installation instructions. Its final dataset has 61,082 files and
61,083 components. A complete baseline extraction/SHA comparison found zero
mismatches; final verification matches 19 unchanged cabinets byte-for-byte and
freshly extracts/SHA-checks all 10,404 files in the three changed cabinets,
including both shipped launchers. All cabinet memberships/sizes and table
invariants pass. The extracted app passes 17 editor and six wizard/migration
checks. Both model-import routes pass valid-pack (exit 0) and incomplete-pack
(exit 1) tests using isolated account data and existing model hardlinks.

The PowerShell route's original stale GUI-process exit-code failure is fixed by
waiting on the actual process. The native batch route additionally works with
spaces and does not require changing PowerShell execution policy. Actual MSI
install/upgrade/uninstall checks use a tiny hosted fixture; the full-size app is
tested by extraction. Full-size clean-VM installation and exhaustive ICE scans
remain additional production qualification. Nothing was installed on the
owner's machine for these MSI checks. Receipts are in `assets/msi-preview-delivery/`.

## Earlier Windows baselines

The original Windows preview files remain available for comparison:

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `TheoremDeskUserSetup-x64-1.143.17939.exe` | 1,036,472,870 | `5d4d51fafd3a31c5b7c8d94d37cc6007a321b785f3a35f2928c9d5f8ed1764ab` |
| `TheoremDeskSetup-x64-1.143.17939.exe` | 1,036,472,445 | `ab41b970824346c7a57d3ef56f321e7d8e1c28b63c379a8a45cd37b63d5d8519` |

Both include the extension built at `77fb2e3`. Both are unsigned. Compilation,
checksums and the split model pack have been checked. The per-user preview
has now been silently installed, checked and uninstalled; the all-users preview
has also installed successfully and passed its workflow after shared-cache repair.
Its offline suite passed 53/54, exposing a figure extraction bug fixed later.
Both baseline test installations were removed successfully. Interactive setup
pages remain untested. Later extension fixes and the runtime-cache uninstall rule
are not in these baseline files. `TESTING.md`
distinguishes original installed-app checks from compiled extension overlays.

## Rebuilding Windows previews

After a complete app build, run in Git Bash:

```bash
bash theoremdesk/build_installer.sh both
```

To keep baseline artifacts distinct from current-source previews, set
`TD_INSTALLER_VERSION` to a portable filename label such as
`1.143.17939-preview-<commit>`. This changes artifact filenames only; the
embedded application version still comes from the pinned app build.

The `user` and `system` arguments build one target. Building does not install
either package. The offline pack stays in `assets/TheoremDesk-AI` alongside
the installers. Its preparation verifies each source and destination against
the pinned size and SHA-256 in `tools/tools.json`; changed files are copied
through a temporary file and verified before replacing an old destination.
An invalid source fails before changing an existing pack.

To recheck or repair only that pack:

```bash
node theoremdesk/installer/prepare_model_pack.js \
  theoremdesk/tools/tools.json win32-x64 \
  theoremdesk/.cache/tools assets/TheoremDesk-AI
```

The release regression tests use tiny fixtures and no compiler installation:

```bash
node --test theoremdesk/tests/*.test.js
```

## Requirements for a public release

Windows signing needs the owner's signing certificate or service configuration.
Apple signing and notarization need an Apple Developer identity, credentials,
and a macOS build runner. No signing secrets were configured in this repository
when checked. Signing changes each artifact's hash; regenerate checksums after
signing. Never label a successfully compiled package as signed or installed.

The Windows MSI has an independent TheoremDesk recipe; do not run the upstream
VSCodium MSI builder. Use portable WiX 3.14.1 (`wix3141rtm`,
`wix314-binaries.zip`, SHA-256
`6ac824e1642d6f7277d0ed7ea09411a508f6116ba6fae0aa5f2c7daa2ff43d31`),
extracted into an ignored build directory. No compiler installation is needed.

```powershell
./theoremdesk/installer/build_msi.ps1 -AppRoot ./VSCode-win32-x64 `
  -WixDirectory ./assets/wix314 -OutputDirectory ./assets/msi-preview
```

Distribute the MSI **and every adjacent `td*.cab` file** together. The package
installs for all users into `Program Files/TheoremDesk MSI`, with independent
MSI product registration and upgrade identity. It can coexist with the EXE
installer. Reproducible Python bytecode, source maps and AI weights are excluded;
Python sources and Lean libraries remain. Its file sequence columns use WiX's
large-package schema; external cabinets avoid the embedded-MSI size limit.
MSI uninstall removes its owned installation directory and generated caches,
preserving account data, models and research outside that directory.

Run the installed `Install-AI.cmd` with the path to `TheoremDesk-AI` as the
intended user to import the separate checksum-pinned models using the bundled
runtime. It works without changing PowerShell execution policy. The optional
`Install-AI.ps1` explicitly waits for the native process and checks its exit code;
both launchers pass real valid-pack and incomplete-pack tests in isolated data
folders. The batch route also passes a source path containing spaces.
MSI setup performs no model downloads or inference and does not change PATH,
file associations, other editor registrations or update feeds. The manual/CI
`TheoremDesk MSI lifecycle` workflow tests real MSI install, major upgrade,
downgrade rejection and cleanup using a tiny fixture on a disposable runner;
it does not install anything on the owner's machine.

Every MSI build also validates the complete database using
`check_msi_tables.ps1`: component/file/registry key-path reciprocity, unique
GUIDs and target paths, owned installation and registry scope, feature coverage,
private-font language metadata, and file-sequence/cabinet coverage. This follows
[Windows Installer's key-path reciprocity rules](https://learn.microsoft.com/en-us/windows/win32/msi/ice02).
The legacy ICE02/03 SQL scans take many minutes on the 61,081-file payload.
For large previews the builder uses the complete-dataset checks and cabinet
extraction/hash verification; the tiny actual install/upgrade fixture runs every
ICE. Add `-FullValidation` to request exhaustive ICE scanning on a full-size
package as an additional qualification step. Do not describe the default
large-preview checks as a completed exhaustive ICE run.

The `TheoremDesk Linux formats` workflow repackages the checksum-pinned native
DEB from build `49118806979`. The AppImage uses separately pinned linuxdeploy,
appimagetool and type-2 runtime hashes in `installer/appimage-tools.json`.
Dependency deployment keeps Electron beside its resources and scans the bundled
tools as well. It embeds no inherited updater or AI weights. Invoke
`./TheoremDesk-*.AppImage --theoremdesk-install-ai /path/to/TheoremDesk-AI`
to import the verified offline models for the current account. Normal launch
preserves command-line arguments and Electron's default sandbox behavior.
The native build checks tools and the editor workflow from an actual read-only
SquashFS mount, plus the runtime's FUSE-independent extraction route. Builds
are previews, with no model inference or public publication on hosted runners.

The same workflow's `snap` choice builds on disposable Ubuntu 24.04 using
Snapcraft 8.x, `core24`, classic confinement and development grade. The recipe
stages its desktop dependencies and Git and patches native ELF interpreter paths
for the snap base. Normal launch preserves sandbox flags and the existing
account's data location. AI import uses
`theoremdesk --theoremdesk-install-ai /path/to/TheoremDesk-AI`.
Classic Snap Store publication needs a separate review; this workflow builds
unsigned sideloadable previews only. It tests actual installation with
`--dangerous --classic`, read-only tools/editor behavior and removal with user
data preservation on the hosted runner. `build_snap.sh` refuses to run on a
workstation because its build mode can install OS dependencies.

The older WSL fixture contains only `resources`. A complete branded Linux
desktop app and corrected DEB/RPM packages pass native editor/template and
installed lifecycle checks. The downloaded DEB passes local offline-model QA.
The Apple Silicon macOS toolchain manifest now pins matching official release
assets and published SHA-256 digests. Native Python/TeX/Lean bundling and
toolchain/template and packaged read-only DMG checks passed; native AI inference
remains untested. Use Bash 4.4 or newer, coreutils and
zstd for the build; the system Bash is too old. Models must remain a separate,
checksum-pinned pack on every platform.

The manually dispatched `TheoremDesk native toolchains` workflow bundles
Python, TeX and Lean on an Apple Silicon runner, then checks first launch,
second-launch stability and all manuscript templates with dead proxies.
It downloads no AI binaries or model weights and performs no model inference.
This validates tools only; it neither produces nor publishes a desktop package.

## Native preview builds

The manually dispatched `TheoremDesk native preview` workflow builds a complete
branded Linux x64 or Apple Silicon desktop app in an isolated hosted runner.
It checks native tools, all manuscript templates and the editor workflow with
synthetic replies. It never downloads model weights or performs model inference.
Unsigned preview artifacts are retained for one day for local validation; they
are not published releases. See the results and platform limits above.

`TD_MODEL_LAYOUT=separate` makes `bundle_tools.sh` package the pinned AI runtime
and model download metadata without weights. The default remains `bundled`,
and the normal build's complete offline test remains required. Separate mode
refuses an existing bundle containing GGUF files, preserving those files.

The native preview includes `Install-AI.sh`. Run it with the adjacent
checksum-pinned `TheoremDesk-AI` folder to install weights for the current
account, using the app's runtime and the existing verified model-pack copier.
It needs no system Node or network access. Model inference must be validated
locally after importing the pack.

Updates stay disabled by `env.sh` and `merge_product.js`. A production update
feed needs a hosting destination and tested platform/version mappings to
signed, published artifacts, including the separate model-pack behavior.
Do not restore the inherited VSCodium feed. The inherited release workflows
remain archived; the active CI checks source, tests and packaging orchestration.

Actual all-users installation and interactive setup testing require the owner's
authorization to install software. Public release publication and production
feed activation are separate from the standing permission to commit and push
source changes.

Linux package hooks are owned by TheoremDesk: they register only its command,
desktop entries and editor alternative, and remove only app-local runtime cache
on uninstall. They neither manage Microsoft/VSCodium repositories or signing
keys nor install a Copilot command. User data stays separate. The initial
`d9d60e0` Linux DEB/RPM candidates retain inherited hooks and are superseded;
only their validated portable app is reused while rebuilding corrected packages.
The preview Debian maintainer address uses `.invalid`; choose a project contact
before publishing a release.

The Linux AI runtime's ELF requirements include GLIBC 2.34 and GLIBCXX 3.4.30.
The package metadata declares those requirements, including Debian's GCC 12
runtime floor, rather than relying only on the editor's dependency scanner.
See [GCC's library ABI history](https://gcc.gnu.org/onlinedocs/libstdc%2B%2B/manual/abi.html).

## Research beta distribution gate

See [Apple Silicon qualification](MAC_BETA.md) for the isolated local command, hardware checklist and feedback plan. The [integrated unsigned CI build](https://github.com/Sudo-RR/theoremdesk/actions/runs/50186812709) targets c0fa4d2. The prior d9d60e0 receipt does not qualify a new DMG. CI artifacts have short retention. Match the exact revision and digest before use.

### Internal build receipt, 18 December 2026

`TheoremDesk-darwin-arm64-1.143.17939-preview-c0fa4d2.dmg`, 2,093,909,611 bytes. The downloaded image matched SHA-256 `8f9c02416b87fdbb66bb289fc527bb6bf6fb2324611d956aab3dcbe1af37399e`. This digest covers the DMG itself. The [initial mounted run](https://github.com/Sudo-RR/theoremdesk/actions/runs/50286690416) passed integrity verification, startup, refusal of an incomplete model pack and 17/17 editor workflow checks. Its separate LaTeX step failed. The [retry with the d93a082 harness](https://github.com/Sudo-RR/theoremdesk/actions/runs/50289880847) passed 17/17 workflow checks and 10/10 LaTeX checks on the same read-only DMG after canonicalising the temporary path. The initial log did not establish the failure cause. These checks use no model weights.

The image predates the concurrent source publication fix in 6f9b470 and the ZIP collision fix in d93a082. Rebuild and repeat mounted and device checks before promoting any newer commit. The current local harness loads template assets and the snapshot implementation from the mounted image. Keep the harness revision with the image digest.

[Developer ID preparation](MAC_SIGNING.md) is disabled. The verification-only script checks a future signed artifact. Its shell syntax and unsupported-host refusal were exercised on Windows. Apple signing, notarization, stapling, quarantine, ordinary Finder launch and distribution remain pending owner approval and hardware. No secret or automatic release flow was added.
