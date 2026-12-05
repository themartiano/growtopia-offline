#!/bin/zsh
set -euo pipefail
unsetopt BG_NICE

readonly project_root="${0:A:h:h}"
# GROWTOPIA_OFFLINE_HOME holds saves and runtime files (the packaged app uses
# ~/Library/Application Support/Growtopia Offline); logs may live elsewhere.
readonly runtime_dir="${GROWTOPIA_OFFLINE_HOME:-$project_root}/runtime"
if [[ -n "${GROWTOPIA_OFFLINE_LOG_DIR:-}" ]]; then
  /bin/mkdir -p "$GROWTOPIA_OFFLINE_LOG_DIR"
  readonly server_log="$GROWTOPIA_OFFLINE_LOG_DIR/server.log"
else
  readonly server_log="$runtime_dir/offline-lab-server.log"
fi

typeset lan_mode=0
typeset -a client_arguments=()
while (( $# )); do
  case "$1" in
    --lan) lan_mode=1; shift ;;
    *) print -u2 "Usage: $0 [--lan]"; exit 2 ;;
  esac
done

typeset server_pid=""
typeset client_pid=""

cleanup() {
  local exit_status=$?
  trap - EXIT

  if [[ -n "$client_pid" ]] && /bin/kill -0 "$client_pid" 2>/dev/null; then
    print "[offline-lab] stopping launched client (pid $client_pid)"
    /bin/kill -TERM "$client_pid" 2>/dev/null || true
    for _attempt in {1..30}; do
      /bin/kill -0 "$client_pid" 2>/dev/null || break
      /bin/sleep 0.1
    done
    if /bin/kill -0 "$client_pid" 2>/dev/null; then
      print -u2 "[offline-lab] launched client did not stop after SIGTERM; stopping its exact pid"
      /bin/kill -KILL "$client_pid" 2>/dev/null || true
    fi
    wait "$client_pid" 2>/dev/null || true
  fi

  if [[ -n "$server_pid" ]] && /bin/kill -0 "$server_pid" 2>/dev/null; then
    print "[offline-lab] stopping local server (pid $server_pid)"
    /bin/kill -TERM "$server_pid" 2>/dev/null || true
    for _attempt in {1..50}; do
      /bin/kill -0 "$server_pid" 2>/dev/null || break
      /bin/sleep 0.1
    done
    if /bin/kill -0 "$server_pid" 2>/dev/null; then
      print -u2 "[offline-lab] local server did not stop after SIGTERM; stopping its exact pid"
      /bin/kill -KILL "$server_pid" 2>/dev/null || true
    fi
    wait "$server_pid" 2>/dev/null || true
  fi

  exit "$exit_status"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

if ! command -v node >/dev/null 2>&1; then
  print -u2 "Node.js and Rust/Cargo are required. Install dependencies first with: npm ci"
  exit 1
fi

/bin/mkdir -p "$runtime_dir"

# growtopia.js' native ENet host aborts on EADDRINUSE before JavaScript can
# turn it into a useful error. Detect both loopback listeners first so a stale
# probe or a separately started `npm start` is reported without a Rust panic.
if /usr/sbin/lsof -nP -iUDP:16999 >/dev/null 2>&1; then
  print -u2 "[offline-lab] UDP 16999 is already in use; another local server is running."
  /usr/sbin/lsof -nP -iUDP:16999 >&2 || true
  print -u2 "[offline-lab] stop that exact process, or keep using the existing server instead of starting a second one."
  exit 48
fi
if /usr/sbin/lsof -nP -iTCP:17000 -sTCP:LISTEN >/dev/null 2>&1; then
  print -u2 "[offline-lab] TCP 17000 is already in use; another local login shim is running."
  /usr/sbin/lsof -nP -iTCP:17000 -sTCP:LISTEN >&2 || true
  print -u2 "[offline-lab] stop that exact process, or keep using the existing server instead of starting a second one."
  exit 48
fi

# package.json maps `npm start` to this entry point. Starting Node directly
# gives this runner ownership of the precise server process it must clean up.
(
  cd "$project_root"
  if (( lan_mode )); then exec node src/server.mjs --lan
  else exec node src/server.mjs
  fi
) >| "$server_log" 2>&1 &
server_pid=$!

typeset -i server_ready=0
for _attempt in {1..200}; do
  if /usr/bin/grep -Fq "[offline-lab] ENet listening" "$server_log"; then
    server_ready=1
    break
  fi
  if ! /bin/kill -0 "$server_pid" 2>/dev/null; then
    typeset -i server_status=0
    wait "$server_pid" || server_status=$?
    (( server_status == 0 )) && server_status=1
    print -u2 "[offline-lab] local server exited before it became ready (status $server_status)"
    /usr/bin/tail -n 60 "$server_log" >&2
    exit "$server_status"
  fi
  /bin/sleep 0.1
done

if (( server_ready == 0 )); then
  print -u2 "[offline-lab] local server did not become ready within 20 seconds"
  /usr/bin/tail -n 60 "$server_log" >&2
  exit 1
fi

print "[offline-lab] local server ready; log: $server_log"
if (( lan_mode )); then
  typeset lan_address="$(/usr/sbin/ipconfig getifaddr en0 2>/dev/null || /usr/sbin/ipconfig getifaddr en1 2>/dev/null || true)"
  typeset lan_invite="$(/usr/bin/tr -d '\r\n' < "$runtime_dir/offline-patch-token")"
  print "[offline-lab] LAN host: ${lan_address:-this Mac's private IPv4}; invitation: $lan_invite"
fi
print "[offline-lab] launching the inspected original client in loopback-only mode"
"$project_root/tools/launch-original-client.sh" "${client_arguments[@]}" &
client_pid=$!

# Keep ownership of both exact child processes. If either side exits, tear down
# the other one instead of leaving a disconnected client or orphaned server.
while /bin/kill -0 "$client_pid" 2>/dev/null; do
  if ! /bin/kill -0 "$server_pid" 2>/dev/null; then
    typeset -i server_status=0
    wait "$server_pid" || server_status=$?
    (( server_status == 0 )) && server_status=1
    server_pid=""
    print -u2 "[offline-lab] local server exited while the client was running (status $server_status)"
    /usr/bin/tail -n 60 "$server_log" >&2
    exit "$server_status"
  fi
  /bin/sleep 0.2
done

typeset -i client_status=0
wait "$client_pid" || client_status=$?
client_pid=""
exit "$client_status"
