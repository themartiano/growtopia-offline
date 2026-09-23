#!/bin/zsh
set -euo pipefail

readonly project_root="${0:A:h:h}"
if (( $# != 6 )) || [[ "$1" != "--server" || "$3" != "--invite" || "$5" != "--profile" ]]; then
  print -u2 "Usage: $0 --server IPv4 --invite TOKEN --profile NAME"
  exit 2
fi
exec "$project_root/tools/launch-original-client.sh" \
  --server "$2" --invite "$4" --profile "$6"
