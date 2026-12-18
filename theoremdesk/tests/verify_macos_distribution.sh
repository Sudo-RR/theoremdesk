#!/usr/bin/env bash
# Verification only, on an already signed and stapled quarantined DMG.
# No credential access, signing, publishing, mounting with write access or policy changes.
set -euo pipefail
[[ "$(uname -s)" == Darwin && "$(uname -m)" == arm64 ]] || { echo 'Requires Apple Silicon macOS' >&2; exit 2; }
dmg="$(cd "$(dirname "${1:?DMG required}")" && pwd)/$(basename "$1")"
digest="${2:?SHA-256 required}"
team="${3:?expected Developer ID team required}"
[[ -f "$dmg" && ! -L "$dmg" && "$digest" =~ ^[a-f0-9]{64}$ && "$team" =~ ^[A-Z0-9]{10}$ ]]
[[ "$(shasum -a 256 "$dmg" | cut -d ' ' -f 1)" == "$digest" ]]
xattr -p com.apple.quarantine "$dmg" >/dev/null
hdiutil verify "$dmg"
verify_team() {
  local info
  codesign --verify --strict --verbose=2 "$1"
  info="$(codesign -dv --verbose=4 "$1" 2>&1)"
  grep -Fxq "TeamIdentifier=$team" <<< "$info"
  grep -q '^Authority=Developer ID Application:' <<< "$info"
}
verify_team "$dmg"
xcrun stapler validate "$dmg"
spctl --assess --type open --context context:primary-signature -v "$dmg"
mount="$(mktemp -d "${TMPDIR:-/tmp}/TheoremDesk-audit.XXXXXXXX")"
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$dmg"
trap 'hdiutil detach "$mount" && rmdir "$mount"' EXIT
app="$mount/TheoremDesk.app"
verify_team "$app"
codesign --verify --deep --strict --verbose=2 "$app"
xcrun stapler validate "$app"
spctl --assess --type execute -vv "$app"
echo "Signature, team, ticket and assessment checks passed for $digest. Finder launch still required."
