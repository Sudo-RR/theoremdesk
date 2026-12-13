#!/usr/bin/env bash
# Diagnose patched ELF loaders without downloading or loading model weights.
set -euo pipefail
app="$(realpath "${1:?pass the mounted Linux app}")"
tools="$app/resources/tools"
test -x "$tools/ai/llama/llama-server"
"$tools/ai/llama/llama-server" --version
mapfile -t toolchains < <(find "$tools/lean/toolchains" -mindepth 1 -maxdepth 1 -type d)
test "${#toolchains[@]}" = 1
lean="${toolchains[0]}"
export PATH="$lean/bin:$PATH" LEAN_SYSROOT="$lean"
"$lean/bin/lean" --version
project="$(mktemp -d -t td-packaged-native-build-XXXXXX)"
cd "$project"
for name in ${!GIT_CONFIG@}; do unset "$name"; done
"$lean/bin/lake" init TDPackageSmoke
"$lean/bin/lake" build
mapfile -t binaries < <(find .lake/build/bin -maxdepth 1 -type f -executable)
test "${#binaries[@]}" -gt 0
for binary in "${binaries[@]}"; do "$binary"; done
printf 'Packaged model-server loader and native Lean compilation passed: %s\n' "$project"
