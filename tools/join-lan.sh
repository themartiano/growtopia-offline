#!/bin/zsh
set -euo pipefail

readonly project_root="${0:A:h:h}"
if (( $# != 4 )) || [[ "$1" != "--server" || "$3" != "--invite" ]]; then
  print -u2 "Usage: $0 --server IPv4 --invite TOKEN"
  exit 2
fi
print "[offline-lab] joining $2"
exec "$project_root/tools/launch-original-client.sh" --server "$2" --invite "$4"
