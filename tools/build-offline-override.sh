#!/bin/zsh
set -euo pipefail

readonly project_root="${0:A:h:h}"
readonly source_path="$project_root/native/offline_override.c"
readonly output_dir="$project_root/runtime/native"
readonly output_path="$output_dir/libgrowtopia_offline.dylib"

/bin/mkdir -p "$output_dir"
/usr/bin/xcrun clang \
  -arch arm64 \
  -dynamiclib \
  -O2 \
  -Wall \
  -Wextra \
  -Werror \
  "$source_path" \
  -o "$output_path"

print "$output_path"
