#!/usr/bin/env bash
# Run on Linux x64 with curl, Node, patchelf, file and desktop-file-utils.
# Input is a disposable staging directory: linuxdeploy adjusts ELF rpaths.
set -euo pipefail
[[ "$(uname -sm)" == 'Linux x86_64' ]] || { echo 'Linux x64 is required' >&2; exit 2; }
app="$(realpath "${1:?pass a disposable complete app directory}")"
output="$(realpath -m "${2:?pass an output directory}")"
version="${3:?pass a portable version label}"
td="$(cd "$(dirname "$0")/.." && pwd)"
[[ "$output/" != "$app/"* ]] || { echo 'Output must be outside the app' >&2; exit 2; }
mkdir -p "$output/build-tools"
node "$td/installer/prepare_appimage.js" "$app" "$version"
while IFS=' ' read -r name sha url; do
  target="$output/build-tools/$name"
  if ! printf '%s  %s\n' "$sha" "$target" | sha256sum --check --status; then
    curl --fail --location --retry 3 "$url" -o "$target.part"
    printf '%s  %s\n' "$sha" "$target.part" | sha256sum --check
    mv "$target.part" "$target"
  fi
  chmod +x "$target"
done < <(node -e 'for(const [name,t] of Object.entries(require(process.argv[1])))console.log(name,t.sha256,t.url)' "$td/installer/appimage-tools.json")
export APPIMAGE_EXTRACT_AND_RUN=1 ARCH=x86_64 VERSION="$version"
# Walk the existing ELF payload, including Python, Lean and the AI runtime;
# copying just Electron's dependencies misses tools and dynamically loaded NSS.
libraries=()
for name in libnss3.so libnssutil3.so libsmime3.so libsoftokn3.so libfreebl3.so libsecret-1.so.0; do
  library="$(find /usr/lib/x86_64-linux-gnu -name "$name" -print -quit)"
  test -n "$library"
  libraries+=(--library "$library")
done
node "$td/installer/elf_payload.js" "$app" > "$output/elf-payload.list"
grep -Fxq "$app/theoremdesk" < <(tr '\0' '\n' < "$output/elf-payload.list") || { echo 'Main executable is not Linux x64 ELF' >&2; exit 2; }
dependencies=()
while IFS= read -r -d '' elf; do dependencies+=(--deploy-deps-only "$elf"); done < "$output/elf-payload.list"
test "${#dependencies[@]}" -gt 0
# Lean plugins resolve Lake through the toolchain loader's library path rather
# than a standalone plugin's RPATH. Supply this context only to deployment;
# never put its glibc compiler sysroot on a process's runtime library path.
lookup="$app/resources/tools/python/lib:$app/resources/tools/ai/llama"
for lean in "$app"/resources/tools/lean/toolchains/*; do
  lookup="$lookup:$lean/lib/lean:$lean/lib/lean-beam:$lean/lib"
done
LD_LIBRARY_PATH="$lookup${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" "$output/build-tools/linuxdeploy" --appdir "$app" "${dependencies[@]}" "${libraries[@]}"
# Keep our launcher: do not use linuxdeploy's generated entry point.
node "$td/installer/prepare_appimage.js" "$app" "$version"
image="$output/TheoremDesk-x86_64-$version.AppImage"
"$output/build-tools/appimagetool" --runtime-file "$output/build-tools/runtime" --comp zstd "$app" "$image"
chmod +x "$image"
(cd "$output" && sha256sum "$(basename "$image")" > SHA256SUMS)
