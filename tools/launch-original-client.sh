#!/bin/zsh
set -euo pipefail
unsetopt BG_NICE

readonly app_path="/Users/dudas/Downloads/Growtopia.app"
readonly executable_path="$app_path/Contents/MacOS/Growtopia"
readonly resources_path="$app_path/Contents/Resources"
readonly profile_path="${0:A:h}/client-loopback.sb"
readonly project_root="${0:A:h:h}"
readonly override_path="$project_root/runtime/native/libgrowtopia_offline.dylib"
readonly audio_override_path="$project_root/runtime/native/libgrowtopia_silent.dylib"
typeset patch_token_path="$project_root/runtime/offline-patch-token"
typeset server_host="127.0.0.1"
typeset invite_token=""
typeset -a profile_arguments=()
while (( $# )); do
  case "$1" in
    --state-dir)
      if (( $# < 2 )) || [[ -z "$2" ]]; then print -u2 "Missing --state-dir value"; exit 2; fi
      patch_token_path="${2:A}/offline-patch-token"
      profile_arguments+=("$1" "$2")
      shift 2 ;;
    --profile)
      if (( $# < 2 )) || [[ -z "$2" ]]; then print -u2 "Missing --profile value"; exit 2; fi
      profile_arguments+=("$1" "$2")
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
    *) print -u2 "Usage: $0 [--state-dir PATH] [--profile NAME] [--server IPv4 --invite TOKEN]"; exit 2 ;;
  esac
done
readonly patch_token_path
readonly server_host invite_token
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

if [[ ! -f "$override_path" || "$project_root/native/offline_override.c" -nt "$override_path" || "$project_root/native/offline_paste.m" -nt "$override_path" || "$project_root/tools/build-offline-override.sh" -nt "$override_path" ]]; then
  "$project_root/tools/build-offline-override.sh" >/dev/null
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

if [[ "$server_host" != "127.0.0.1" && -z "$invite_token" ]]; then
  print -u2 "A LAN server needs its invitation token."
  exit 1
fi
if [[ -z "$invite_token" && ! -r "$patch_token_path" ]]; then
  print -u2 "The local server patch capability is missing. Start it with npm start first."
  exit 1
fi
# Pick before issuing the short-lived proof. Cancel exits before any client runs.
typeset selection_file="$(/usr/bin/mktemp -t growtopia-profile)"
typeset picker_pid=""
cleanup_profile_selection() {
  if [[ -n "$picker_pid" ]]; then
    /bin/kill -TERM "$picker_pid" 2>/dev/null || true
    wait "$picker_pid" 2>/dev/null || true
  fi
  /bin/rm -f "$selection_file"
}
trap cleanup_profile_selection EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
node "$project_root/tools/select-local-profile.mjs" "${profile_arguments[@]}" > "$selection_file" &
picker_pid=$!
typeset -i selection_status=0
wait "$picker_pid" || selection_status=$?
picker_pid=""
(( selection_status == 0 )) || exit "$selection_status"
selected_profile="$(/bin/cat "$selection_file")"
cleanup_profile_selection
trap - EXIT INT TERM HUP
export GROWTOPIA_OFFLINE_PROFILE="$selected_profile"

patch_token="${invite_token:-$(/usr/bin/tr -d '\r\n' < "$patch_token_path")}"
if ! print -r -- "$patch_token" | /usr/bin/grep -Eq '^[0-9a-f]{64}$'; then
  print -u2 "The local server patch capability is malformed. Restart npm."
  exit 1
fi
export GROWTOPIA_OFFLINE_PATCH_TOKEN="$patch_token"
export GROWTOPIA_OFFLINE_SERVER="$server_host"

typeset sandbox_profile="$profile_path"
typeset lan_profile=""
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

# sandbox-exec is an Apple platform binary, so dyld removes injection variables
# before its main function. Set the variable from a shell already running
# inside the sandbox, immediately before it execs the client.
typeset game_pid=""
cleanup_game() {
  local exit_status=$?
  trap - EXIT
  if [[ -n "$game_pid" ]] && /bin/kill -0 "$game_pid" 2>/dev/null; then
    /bin/kill -TERM "$game_pid" 2>/dev/null || true
    wait "$game_pid" 2>/dev/null || true
  fi
  [[ -z "$lan_profile" ]] || /bin/rm -f "$lan_profile"
  exit "$exit_status"
}
trap cleanup_game EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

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
