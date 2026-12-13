#!/usr/bin/env bash
# Validate a native DEB without system installation or model downloads.
# Usage: TD_NODE=/path/to/node bash test_linux_package.sh <deb> <verified model pack>
set -euo pipefail
[[ "$OSTYPE" == linux* ]] || { echo 'Run this check on Linux or WSL' >&2; exit 2; }
package="$( realpath "${1:?pass the native DEB}" )"
models="$( realpath "${2:?pass the existing pinned model pack directory}" )"
node="${TD_NODE:-node}"
td="$( cd "$( dirname "$0" )/.." && pwd )"
[[ "$(dpkg-deb -f "$package" Package)" == theoremdesk ]] || { echo 'Not a TheoremDesk package' >&2; exit 2; }
(cd "$(dirname "$package")" && sha256sum -c SHA256SUMS)
work="$(mktemp -d -t td-native-package-XXXXXX)"
printf 'Native package fixture: %s\n' "$work"
dpkg-deb -x "$package" "$work/payload"
app="$work/payload/usr/share/theoremdesk"
resources="$app/resources"
test -f "$resources/app/extensions/theoremdesk.theoremdesk-core/out/llm.js"
export XDG_DATA_HOME="$work/account-data"
destination="$XDG_DATA_HOME/theoremdesk/models"
mkdir -p "$destination"
names="$("$node" -e 'const m=require(process.argv[1]);for(const key of ["chat","embedding"]){const f=m[key]?.file;if(typeof f!=="string"||!/^[\w.-]+$/.test(f)||f==="."||f==="..")throw Error("Invalid model filename");console.log(f)}' "$resources/tools/ai/models.json")"
while IFS= read -r name; do
  # Reuse existing immutable pins. Across filesystems, copy into this owned fixture.
  ln "$models/$name" "$destination/$name" 2>/dev/null || cp "$models/$name" "$destination/$name"
done <<< "$names"
# The shipped importer verifies every source and reused destination against its pins.
"$node" "$resources/tools/install_ai_pack.js" "$models"
"$node" -e 'const fs=require("fs"),path=require("path");const root=process.argv[1];const tools=require(path.join(root,"app/extensions/theoremdesk.theoremdesk-core/out/tools"));const {findLocalAi}=require(path.join(root,"app/extensions/theoremdesk.theoremdesk-core/out/llm"));const a=findLocalAi(path.join(root,"tools"),process.platform,tools.dataDirectory(process.platform,process.env,require("os").homedir()));if(!a?.chat.present||!a?.embedding.present)throw Error("Imported models unavailable");console.log("Native package discovers both verified offline models")' "$resources"
export TD_NODE="$node"
bash "$td/test_offline.sh" "$resources"
