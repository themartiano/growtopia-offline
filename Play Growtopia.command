#!/bin/zsh
set -euo pipefail
cd "${0:A:h}"
exec ./tools/run-offline-lab.sh "$@"
