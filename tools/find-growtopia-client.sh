#!/bin/zsh
# Print the path of the installed Growtopia.app (the official macOS client).
# GROWTOPIA_CLIENT_APP overrides the search.
set -euo pipefail
typeset -a candidates=()
[[ -n "${GROWTOPIA_CLIENT_APP:-}" ]] && candidates+=("$GROWTOPIA_CLIENT_APP")
candidates+=("/Applications/Growtopia.app" "$HOME/Applications/Growtopia.app" "$HOME/Downloads/Growtopia.app")
for found in ${(f)"$(/usr/bin/mdfind "kMDItemCFBundleIdentifier == 'com.rtsoft.Growtopia'" 2>/dev/null || true)"}; do
  candidates+=("$found")
done
for app in "${candidates[@]}"; do
  [[ -n "$app" && -x "$app/Contents/MacOS/Growtopia" ]] || continue
  [[ "$app" == /Volumes/* && ! -w "$app" && "$app" != /Volumes/*/Applications/* ]] && continue  # mounted installer DMG
  print -r -- "${app:A}"
  exit 0
done
exit 1
