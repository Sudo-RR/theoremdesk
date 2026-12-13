// Add the existing checksum-verified pack installer to an unsigned native preview.
const fs = require('node:fs');
const path = require('node:path');

function prepareOfflineTools(tools) {
 fs.mkdirSync(tools, { recursive: true });
 fs.copyFileSync(path.join(__dirname, 'prepare_model_pack.js'), path.join(tools, 'prepare_model_pack.js'));
 fs.copyFileSync(path.join(__dirname, '../tools/tools.json'), path.join(tools, 'tools-manifest.json'));
 fs.writeFileSync(path.join(tools, 'install_ai_pack.js'), `
const path = require('node:path');
const os = require('node:os');
const { prepare } = require('./prepare_model_pack');
const { dataDirectory } = require('../app/extensions/theoremdesk.theoremdesk-core/out/tools');
const source = process.argv[2];
if (!source) { console.error('Pass the TheoremDesk-AI folder to the offline installer'); process.exitCode = 2; }
else {
 const destination = path.join(dataDirectory(process.platform, process.env, os.homedir()), 'models');
 prepare(require('./tools-manifest.json'), process.platform + '-' + process.arch, path.resolve(source), destination)
 .then(() => console.log('TheoremDesk: verified offline models installed in ' + destination))
 .catch(error => { console.error(error.message); process.exitCode = 1; });
}
`.trimStart());
}

function prepareNative(resources, platform, appRoot) {
	if (!['linux-x64', 'darwin-arm64'].includes(platform)) { throw new Error('Unsupported native preview platform'); }
	const root = fs.realpathSync(appRoot), resourceRoot = fs.realpathSync(resources);
	if (!resourceRoot.startsWith(root + path.sep)) { throw new Error('Resources must be inside the preview directory'); }
	if (!fs.existsSync(path.join(resourceRoot, 'app/extensions/theoremdesk.theoremdesk-core/out/tools.js'))) {
		throw new Error('Build the core extension before preparing the native preview');
	}
	const tools = path.join(resourceRoot, 'tools');
	prepareOfflineTools(tools);
	const mac = platform === 'darwin-arm64';
	fs.writeFileSync(path.join(root, 'Install-AI.sh'), `#!/usr/bin/env bash
set -euo pipefail
here="$( cd "$( dirname "$0" )" && pwd )"
source_folder="$here/TheoremDesk-AI"
if [[ $# -gt 0 ]]; then source_folder="$1"; fi
if [[ ! -d "$source_folder" ]]; then
  echo 'Usage: bash Install-AI.sh /path/to/TheoremDesk-AI' >&2
  exit 2
fi
ELECTRON_RUN_AS_NODE=1 "$here/${mac ? 'TheoremDesk.app/Contents/MacOS/TheoremDesk' : 'theoremdesk'}" "$here/${mac ? 'TheoremDesk.app/Contents/Resources' : 'resources'}/tools/install_ai_pack.js" "$source_folder"
`, { mode: 0o755 });
	fs.writeFileSync(path.join(root, 'PREVIEW.txt'), `TheoremDesk unsigned ${platform} preview

Keep this directory together. This preview is not signed or notarized.
The AI weights are separate: use the same pinned TheoremDesk-AI pack as Windows.
To install the offline models for your account, run:
  bash Install-AI.sh /path/to/TheoremDesk-AI
The installer verifies every source and copied file before replacing models.
It uses TheoremDesk's bundled runtime and needs no system Node installation.
Alternatively, TheoremDesk can download its pinned models when requested.

Native AI inference has not been tested by the hosted build. Model tests stay local.
`);
}

module.exports = { prepareNative, prepareOfflineTools };
if (require.main === module) {
	try { prepareNative(...process.argv.slice(2)); }
	catch (error) { console.error(error.message); process.exitCode = 1; }
}
