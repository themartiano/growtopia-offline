#!/bin/zsh
set -euo pipefail
unsetopt BG_NICE

readonly profile_path="${0:A:h}/client-loopback.sb"
readonly project_root="${0:A:h:h}"
app_path="$("$project_root/tools/find-growtopia-client.sh")" || {
  print -u2 "Growtopia is not installed. Download it from https://growtopiagame.com and move Growtopia.app to Applications."
  exit 1
}
readonly app_path
readonly executable_path="$app_path/Contents/MacOS/Growtopia"
readonly resources_path="$app_path/Contents/Resources"
readonly override_path="$project_root/runtime/native/libgrowtopia_offline.dylib"
readonly audio_override_path="$project_root/runtime/native/libgrowtopia_silent.dylib"
typeset patch_token_path="${GROWTOPIA_OFFLINE_HOME:-$project_root}/runtime/offline-patch-token"
typeset server_host="127.0.0.1"
typeset invite_token=""
while (( $# )); do
  case "$1" in
    --state-dir)
      if (( $# < 2 )) || [[ -z "$2" ]]; then print -u2 "Missing --state-dir value"; exit 2; fi
      patch_token_path="${2:A}/offline-patch-token"
      shift 2 ;;
    --server)
      if (( $# < 2 )) || ! print -r -- "$2" | /usr/bin/grep -Eq '^([0-9]{1,3}\.){3}[0-9]{1,3}$'; then
        print -u2 "--server requires an IPv4 address"
        exit 2
      fi
      server_host="$2"
      shift 2 ;;
    --invite)
      if (( $# < 2 )) || ! print -r -- "$2" | /usr/bin/grep -Eq '^[0-9a-f]{64}$'; then
        print -u2 "--invite requires the 64-character LAN invitation"
        exit 2
      fi
      invite_token="$2"
      shift 2 ;;
    *) print -u2 "Usage: $0 [--state-dir PATH] [--server IPv4 --invite TOKEN]"; exit 2 ;;
  esac
done
readonly patch_token_path
readonly server_host invite_token
if [[ ! -x "$executable_path" ]]; then
  print -u2 "Growtopia app not found at $app_path"
  exit 1
fi

if [[ ! -f "$override_path" || "$project_root/native/offline_override.c" -nt "$override_path" || "$project_root/native/offline_paste.m" -nt "$override_path" || "$project_root/tools/build-offline-override.sh" -nt "$override_path" ]]; then
  "$project_root/tools/build-offline-override.sh" >/dev/null
fi

# The override locates every patch site by signature. Check this client build
# before starting it for real; the check exits inside the library constructor.
# Distinguish an unsupported client build (exit 78 from our override) from
# macOS blocking Growtopia.app before launch (for example Gatekeeper SIGKILL).
typeset -i check_status=0
typeset check_output=""
check_output="$(GROWTOPIA_OFFLINE_CHECK=1 DYLD_INSERT_LIBRARIES="$override_path" "$executable_path" 2>&1)" || check_status=$?
if (( check_status == 78 )) && [[ "$check_output" == *"[offline-override]"* ]]; then
  version="unknown"
  if [[ -f "$app_path/Contents/Info.plist" ]]; then
    version="$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$app_path/Contents/Info.plist" 2>/dev/null || print unknown)"
  fi
  print -r -- "$check_output" >&2
  print -u2 "This Growtopia version ($version) is not supported by Growtopia Offline yet."
  exit 78
elif (( check_status != 0 )); then
  [[ -n "$check_output" ]] && print -r -- "$check_output" >&2
  print -u2 "macOS blocked Growtopia from opening (status $check_status). Open Growtopia once on its own and allow it in System Settings -> Privacy & Security, then try again."
  exit 77
fi

typeset injected_libraries="$override_path"
case "${GROWTOPIA_OFFLINE_SILENT:-0}" in
  0) ;;
  1)
    if [[ ! -f "$audio_override_path" || "$project_root/native/offline_audio.c" -nt "$audio_override_path" ]]; then
      "$project_root/tools/build-offline-audio.sh" >/dev/null
    fi
    injected_libraries="$injected_libraries:$audio_override_path"
    ;;
  *) print -u2 "GROWTOPIA_OFFLINE_SILENT must be 0 or 1"; exit 2 ;;
esac

# Developer hook: inject an extra diagnostic library (for example a window
# snapshot helper) next to the override.
[[ -n "${GROWTOPIA_OFFLINE_EXTRA_DYLIB:-}" ]] && injected_libraries="$injected_libraries:$GROWTOPIA_OFFLINE_EXTRA_DYLIB"

if [[ "$server_host" != "127.0.0.1" && -z "$invite_token" ]]; then
  print -u2 "A LAN server needs its invitation token."
  exit 1
fi
if [[ -z "$invite_token" && ! -r "$patch_token_path" ]]; then
  print -u2 "The local server patch capability is missing. Start it with npm start first."
  exit 1
fi

patch_token="${invite_token:-$(/usr/bin/tr -d '\r\n' < "$patch_token_path")}"
if ! print -r -- "$patch_token" | /usr/bin/grep -Eq '^[0-9a-f]{64}$'; then
  print -u2 "The local server patch capability is malformed. Restart npm."
  exit 1
fi
export GROWTOPIA_OFFLINE_PATCH_TOKEN="$patch_token"
export GROWTOPIA_OFFLINE_SERVER="$server_host"

typeset sandbox_profile="$profile_path"
typeset lan_profile=""

# sandbox-exec is an Apple platform binary, so dyld removes injection variables
# before its main function. Set the variable from a shell already running
# inside the sandbox, immediately before it execs the client.
typeset game_pid=""
cleanup_game() {
  local exit_status=$?
  trap - EXIT
  if [[ -n "$game_pid" ]] && /bin/kill -0 "$game_pid" 2>/dev/null; then
    /bin/kill -TERM "$game_pid" 2>/dev/null || true
    local waited=0
    while (( waited < 50 )) && /bin/kill -0 "$game_pid" 2>/dev/null; do
      /bin/sleep 0.1
      waited=$((waited + 1))
    done
    if /bin/kill -0 "$game_pid" 2>/dev/null; then /bin/kill -KILL "$game_pid" 2>/dev/null || true; fi
    wait "$game_pid" 2>/dev/null || true
  fi
  [[ -z "$lan_profile" ]] || /bin/rm -f "$lan_profile"
  exit "$exit_status"
}
trap cleanup_game EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

# Created after the cleanup trap, so a failed write never leaves it behind.
if [[ "$server_host" != "127.0.0.1" ]]; then
  lan_profile="$(/usr/bin/mktemp -t growtopia-lan-sandbox)"
  /bin/cat > "$lan_profile" <<EOF
(version 1)
(allow default)
(deny network*)
(allow network-outbound (remote ip "$server_host:*"))
EOF
  sandbox_profile="$lan_profile"
fi

# Give the offline client its own preferences and save.dat so playing offline
# never touches a real Growtopia login, settings or cache.
typeset client_home="${GROWTOPIA_OFFLINE_HOME:-$project_root}/runtime/client-home"
/bin/mkdir -p "$client_home/Library/Application Support"
node "$project_root/tools/prepare-client-home.mjs" "$client_home/Library/Application Support/Growtopia/save.dat"
export CFFIXED_USER_HOME="$client_home"

typeset -i game_status=0
/usr/bin/sandbox-exec -f "$sandbox_profile" /bin/zsh -c '
  export DYLD_INSERT_LIBRARIES="$1"
  cd "$2"
  exec "$3"
' growtopia-offline "$injected_libraries" "$resources_path" "$executable_path" &
game_pid=$!
wait "$game_pid" || game_status=$?
game_pid=""
exit "$game_status"
