#!/usr/bin/env bash
# Only an isolated Ubuntu 24.04 build runner: Snapcraft destructive mode can
# install OS dependencies. Never invoke this on an owner's workstation.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == Linux ]] || { echo 'Use the isolated Linux formats workflow' >&2; exit 2; }
app="$(realpath "${1:?pass the staged native application}")"
output="$(realpath -m "${2:?pass an output directory}")"
version="${3:?pass a version label}"
td="$(cd "$(dirname "$0")/.." && pwd)"
project="$output/snap-project"
test ! -e "$project"
mkdir -p "$project/source"
# Both directories are disposable fixtures on the same runner volume.
cp -al "$app" "$project/source/theoremdesk"
node "$td/installer/prepare_snap.js" "$project" "$version"
(cd "$project" && sudo snapcraft pack --destructive-mode --output "$output/theoremdesk_${version}_amd64.snap")
(cd "$output" && sha256sum "theoremdesk_${version}_amd64.snap" > SHA256SUMS)
