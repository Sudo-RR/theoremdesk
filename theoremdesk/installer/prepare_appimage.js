const fs = require('node:fs');
const path = require('node:path');
function prepareAppImage(root, version) {
 if (!/^[\w.-]+$/.test(version)) throw Error('Invalid portable version');
 root = fs.realpathSync(root);
 for (const file of ['theoremdesk', 'resources/app/product.json', 'resources/app/resources/linux/code.png']) {
  if (!fs.statSync(path.join(root, file)).isFile()) throw Error('Incomplete Linux app: ' + file);
 }
 const product = JSON.parse(fs.readFileSync(path.join(root, 'resources/app/product.json'), 'utf8'));
 if (product.applicationName !== 'theoremdesk') throw Error('Refuse a different product');
 const models = path.join(root, 'resources/tools/ai/models');
 if (fs.existsSync(models) && fs.readdirSync(models).some(n => n.toLowerCase().endsWith('.gguf'))) throw Error('AI weights must remain separate');
 fs.copyFileSync(path.join(root, 'resources/app/resources/linux/code.png'), path.join(root, 'theoremdesk.png'));
 fs.writeFileSync(path.join(root, 'theoremdesk.desktop'), `[Desktop Entry]\nType=Application\nName=TheoremDesk\nComment=Mathematics and physics workspace\nExec=AppRun %F\nIcon=theoremdesk\nCategories=Development;Science;Math;\nTerminal=false\nX-AppImage-Version=${version}\nStartupWMClass=TheoremDesk\n`);
 fs.writeFileSync(path.join(root, 'AppRun'), `#!/usr/bin/env bash
set -euo pipefail
here="$( cd "$( dirname "$0" )" && pwd )"
export LD_LIBRARY_PATH="$here/usr/lib\${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
# Electron stays beside resources; dependency deployment must not move it.
if [[ "\${1:-}" == --theoremdesk-install-ai ]]; then
 shift
 if [[ $# != 1 ]]; then echo 'Usage: TheoremDesk.AppImage --theoremdesk-install-ai /path/to/TheoremDesk-AI' >&2; exit 2; fi
 export ELECTRON_RUN_AS_NODE=1
 exec "$here/theoremdesk" "$here/resources/tools/install_ai_pack.js" "$1"
fi
exec "$here/theoremdesk" "$@"
`, { mode: 0o755 });
 fs.chmodSync(path.join(root, 'AppRun'), 0o755);
}
module.exports = { prepareAppImage };
if (require.main === module) { try { prepareAppImage(...process.argv.slice(2)); } catch (error) { console.error(error); process.exitCode = 1; } }
