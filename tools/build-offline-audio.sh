#!/bin/zsh
set -euo pipefail
readonly project_root="${0:A:h:h}"
readonly output_dir="$project_root/runtime/native"
/bin/mkdir -p "$output_dir"
/usr/bin/xcrun clang -arch arm64 -dynamiclib -O2 -Wall -Wextra -Werror \
  -Wl,-undefined,dynamic_lookup "$project_root/native/offline_audio.c" \
  -o "$output_dir/libgrowtopia_silent.dylib"
print "$output_dir/libgrowtopia_silent.dylib"
