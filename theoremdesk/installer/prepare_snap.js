const fs = require('node:fs');
const path = require('node:path');
function prepareSnap(project, version) {
 if (!/^[\w.-]{1,32}$/.test(version)) throw Error('Invalid snap version');
 const source = path.join(project, 'source/theoremdesk');
 const product = JSON.parse(fs.readFileSync(path.join(source, 'resources/app/product.json'), 'utf8'));
 if (product.applicationName !== 'theoremdesk') throw Error('Refuse a different product');
 const models = path.join(source, 'resources/tools/ai/models');
 if (fs.existsSync(models) && fs.readdirSync(models).some(n => n.toLowerCase().endsWith('.gguf'))) throw Error('AI weights must remain separate');
 const snap = path.join(project, 'snap'); fs.mkdirSync(path.join(snap, 'local/bin'), { recursive: true });
 fs.mkdirSync(path.join(snap, 'local/share/applications'), { recursive: true });
 fs.mkdirSync(path.join(snap, 'gui'), { recursive: true });
 fs.copyFileSync(path.join(source, 'resources/app/resources/linux/code.png'), path.join(snap, 'gui/theoremdesk.png'));
 fs.writeFileSync(path.join(snap, 'local/share/applications/theoremdesk.desktop'), '[Desktop Entry]\nType=Application\nName=TheoremDesk\nExec=theoremdesk %F\nIcon=${SNAP}/meta/gui/theoremdesk.png\nTerminal=false\nCategories=Development;Science;Math;\nStartupWMClass=TheoremDesk\n');
 fs.writeFileSync(path.join(snap, 'local/bin/theoremdesk-launch'), `#!/usr/bin/env bash
set -euo pipefail
: "\${SNAP:?Launch this package with snap run theoremdesk}"
export PATH="$SNAP/usr/bin:$SNAP/bin:$PATH"
export LD_LIBRARY_PATH="$SNAP/usr/lib/x86_64-linux-gnu:$SNAP/lib/x86_64-linux-gnu\${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
app="$SNAP/usr/lib/theoremdesk"
if [[ "\${1:-}" == --theoremdesk-install-ai ]]; then
 shift
 if [[ $# != 1 ]]; then echo 'Usage: theoremdesk --theoremdesk-install-ai /path/to/TheoremDesk-AI' >&2; exit 2; fi
 export ELECTRON_RUN_AS_NODE=1
 exec "$app/theoremdesk" "$app/resources/tools/install_ai_pack.js" "$1"
fi
exec "$app/theoremdesk" "$@"
`, { mode: 0o755 });
 fs.chmodSync(path.join(snap, 'local/bin/theoremdesk-launch'), 0o755);
 fs.writeFileSync(path.join(snap, 'snapcraft.yaml'), `name: theoremdesk
version: '${version}'
summary: Mathematics and physics workspace
description: |
  Lean, LaTeX, Python and local AI for mathematics and physics.
  Unsigned development preview. AI weights are imported separately using
  theoremdesk --theoremdesk-install-ai /path/to/TheoremDesk-AI.
base: core24
grade: devel
confinement: classic
compression: lzo
icon: snap/gui/theoremdesk.png
platforms:
  amd64:
parts:
  desktop:
    plugin: dump
    source: source
    organize:
      theoremdesk: usr/lib/theoremdesk
    build-attributes: [enable-patchelf]
    stage-packages:
      - git
      - ca-certificates
      - libgtk-3-0t64
      - libnss3
      - libasound2t64
      - libgbm1
      - libxss1
      - libsecret-1-0
      - libxkbfile1
      - libgomp1
      - libstdc++6
      - libcrypt1
      - libffi8
      - libsqlite3-0
      - liblzma5
      - zlib1g
      - libssl3t64
      - libreadline8t64
      - libuuid1
      - libncurses6
      - libtinfo6
      - xdg-utils
  launcher:
    plugin: dump
    source: snap/local
apps:
  theoremdesk:
    command: bin/theoremdesk-launch
    desktop: share/applications/theoremdesk.desktop
`);
}
module.exports = { prepareSnap };
if (require.main === module) { try { prepareSnap(...process.argv.slice(2)); } catch (error) { console.error(error); process.exitCode = 1; } }
