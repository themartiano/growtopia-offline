#!/bin/zsh
set -euo pipefail

readonly app_path="/Users/dudas/Downloads/Growtopia.app"
readonly executable_path="$app_path/Contents/MacOS/Growtopia"
readonly resources_path="$app_path/Contents/Resources"
readonly profile_path="${0:A:h}/client-loopback.sb"
readonly project_root="${0:A:h:h}"
readonly override_path="$project_root/runtime/native/libgrowtopia_offline.dylib"
typeset patch_token_path="$project_root/runtime/offline-patch-token"
if (( $# )); then
  if [[ $# != 2 || "$1" != "--state-dir" || -z "$2" ]]; then
    print -u2 "Usage: $0 [--state-dir PATH]"
    exit 2
  fi
  # Match server.mjs --state-dir without replacing the player's normal ticket.
  patch_token_path="${2:A}/offline-patch-token"
fi
readonly patch_token_path
readonly expected_sha256="f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4"

if [[ ! -x "$executable_path" ]]; then
  print -u2 "Growtopia app not found at $app_path"
  exit 1
fi

actual_sha256="$(/usr/bin/shasum -a 256 "$executable_path" | /usr/bin/cut -d ' ' -f 1)"
if [[ "$actual_sha256" != "$expected_sha256" ]]; then
  print -u2 "Unsupported Growtopia executable (expected the inspected 5.55 build)."
  print -u2 "Expected: $expected_sha256"
  print -u2 "Actual:   $actual_sha256"
  exit 1
fi

if [[ ! -f "$override_path" || "$project_root/native/offline_override.c" -nt "$override_path" ]]; then
  "$project_root/tools/build-offline-override.sh" >/dev/null
fi

if [[ ! -r "$patch_token_path" ]]; then
  print -u2 "The local server patch capability is missing. Start it with npm start first."
  exit 1
fi
patch_token="$(/usr/bin/tr -d '\r\n' < "$patch_token_path")"
if ! print -r -- "$patch_token" | /usr/bin/grep -Eq '^[0-9a-f]{64}$'; then
  print -u2 "The local server patch capability is malformed. Restart npm."
  exit 1
fi
export GROWTOPIA_OFFLINE_PATCH_TOKEN="$patch_token"

# sandbox-exec is an Apple platform binary, so dyld removes injection variables
# before its main function. Set the variable from a shell already running
# inside the sandbox, immediately before it execs the client.
exec /usr/bin/sandbox-exec -f "$profile_path" /bin/zsh -c '
  export DYLD_INSERT_LIBRARIES="$1"
  cd "$2"
  exec "$3"
' growtopia-offline "$override_path" "$resources_path" "$executable_path"
