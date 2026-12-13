#!/usr/bin/env bash
# Extract a validated AppImage and reuse existing pinned weights. No OS install.
set -euo pipefail
[[ "$OSTYPE" == linux* && "${GITHUB_ACTIONS:-}" != true ]] || { echo 'Local Linux/WSL only' >&2; exit 2; }
image="$(realpath "${1:?pass the AppImage}")"
models="$(realpath "${2:?pass the existing model pack}")"
if [[ "${TD_LOCAL_NS:-}" != 1 ]]; then exec env TD_LOCAL_NS=1 unshare -rn bash "$0" "$image" "$models"; fi
ip link set lo up
test -z "$(ip route)"
node="${TD_NODE:-node}"
td="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d -t td-appimage-local-XXXXXX)"
echo "Local AppImage fixture: $work"
(cd "$work" && "$image" --appimage-extract > extract.log)
resources="$work/squashfs-root/resources"
export XDG_DATA_HOME="$work/account-data"
destination="$XDG_DATA_HOME/theoremdesk/models"
mkdir -p "$destination"
names="$("$node" -e 'for(const m of Object.values(require(process.argv[1]))){if(m&&typeof m==="object"&&typeof m.file==="string"){if(!/^[\w.-]+$/.test(m.file)||m.file==="."||m.file==="..")throw Error("Invalid model filename");console.log(m.file)}}' "$resources/tools/ai/models.json")"
while IFS= read -r name; do ln "$models/$name" "$destination/$name" || { echo 'Use model pack and temporary directory on the same filesystem to avoid copying weights' >&2; exit 2; }; done <<< "$names"
"$node" "$resources/tools/install_ai_pack.js" "$models"
export TD_APPIMAGE_LIB="$work/squashfs-root/usr/lib"
"$node" "$td/tests/local_model_smoke.js" "$resources" | tee "$work/model-smoke.json"
