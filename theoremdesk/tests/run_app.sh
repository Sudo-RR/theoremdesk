#!/usr/bin/env bash
# Native editor fixtures with synthetic replies, never real model inference.
set -euo pipefail
app="$( cd "${1:?usage: run_app.sh <native preview directory> [workflow|wizard-create|latex]}" && pwd )"
mode="${2:-workflow}"
case "$mode" in workflow|wizard-create|latex) ;; *) echo 'Unsupported native fixture mode' >&2; exit 2 ;; esac
td="$( cd "$( dirname "$0" )/.." && pwd )"
if [[ "$OSTYPE" == darwin* ]]; then
  binary="$app/TheoremDesk.app/Contents/MacOS/TheoremDesk"
  resources="$app/TheoremDesk.app/Contents/Resources"
else
  binary="$app/theoremdesk"
  resources="$app/resources"
fi
if [[ -n "${TD_APP_TEST_BINARY:-}" ]]; then binary="$TD_APP_TEST_BINARY"; fi
test -x "$binary"
test -f "$resources/app/extensions/theoremdesk.theoremdesk-core/package.json"
root="$( mktemp -d "${TMPDIR:-/tmp}/td-native-app-XXXXXX" )"
mkdir -p "$root/project" "$root/profile/User" "$root/extensions"
printf '%s\n' '{"latex-workshop.latex.autoBuild.run":"never","workbench.startupEditor":"none","extensions.autoUpdate":false,"extensions.autoCheckUpdates":false}' > "$root/profile/User/settings.json"
# Only this test process and its children; the caller's credentials are unchanged.
for name in ${!GIT_CONFIG@}; do unset "$name"; done
export TD_APP_TEST_MODE="$mode" TD_APP_TEST_OUT="${TD_APP_TEST_OUT:-$root/$mode-results.json}"
if [[ "$OSTYPE" == linux* ]]; then export XDG_DATA_HOME="$root/data"; fi
args=(--user-data-dir "$root/profile" --extensions-dir "$root/extensions" --disable-workspace-trust --skip-welcome --skip-release-notes --disable-gpu "--extensionDevelopmentPath=$resources/app/extensions/theoremdesk.theoremdesk-core" "--extensionTestsPath=$td/tests/app/index.js" "$root/project")
if [[ "${TD_APP_TEST_NO_SANDBOX:-}" == 1 ]]; then args=(--no-sandbox "${args[@]}"); fi
printf 'Native fixture results: %s\n' "$TD_APP_TEST_OUT"
if [[ "${TD_APP_TEST_XVFB:-}" == 1 ]]; then xvfb-run -a "$binary" "${args[@]}"; else "$binary" "${args[@]}"; fi
