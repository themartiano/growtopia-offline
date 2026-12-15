#!/bin/zsh
# Builds a self-contained "Growtopia Offline.app" (Apple Silicon) and a zip for
# GitHub Releases. The app bundles Node.js, the server, the patched native
# transport and the client override; Growtopia itself and its item database
# are not included (the app downloads the item database on first launch).
#
#   ./tools/build-release.sh [VERSION]
set -euo pipefail

readonly project_root="${0:A:h:h}"
readonly version="${1:-$(node -p 'require("'"$project_root"'/package.json").version')}"
readonly node_version="${GROWTOPIA_RELEASE_NODE:-$(node -p 'process.versions.node')}"
readonly dist="$project_root/dist"
readonly cache="$project_root/runtime/release-cache"
readonly stage="$dist/stage"
readonly app="$stage/Growtopia Offline.app"
readonly resources="$app/Contents/Resources"
readonly zip_path="$dist/Growtopia-Offline-$version-macOS-arm64.zip"
if [[ -z "${DEVELOPER_DIR:-}" && -d /Library/Developer/CommandLineTools ]]; then
  export DEVELOPER_DIR=/Library/Developer/CommandLineTools
fi

[[ "$(uname -m)" == "arm64" ]] || { print -u2 "Build the release on an Apple Silicon Mac."; exit 1; }
print "Building Growtopia Offline $version with Node.js $node_version"

# 1. Native pieces: the patched ENet transport and the client override.
(cd "$project_root" && node tools/build-native-transport.mjs --force)
"$project_root/tools/build-offline-override.sh" >/dev/null
"$project_root/tools/build-offline-audio.sh" >/dev/null

# 2. Official Node.js runtime, verified against nodejs.org's checksums.
/bin/mkdir -p "$cache"
readonly node_archive="node-v$node_version-darwin-arm64.tar.gz"
if [[ ! -f "$cache/$node_archive" ]]; then
  /usr/bin/curl --fail --location --silent --show-error -o "$cache/$node_archive.tmp" "https://nodejs.org/dist/v$node_version/$node_archive"
  /bin/mv "$cache/$node_archive.tmp" "$cache/$node_archive"
fi
/usr/bin/curl --fail --location --silent --show-error -o "$cache/SHASUMS256-$node_version.txt" "https://nodejs.org/dist/v$node_version/SHASUMS256.txt"
expected="$(/usr/bin/awk -v f="$node_archive" '$2 == f { print $1 }' "$cache/SHASUMS256-$node_version.txt")"
actual="$(/usr/bin/shasum -a 256 "$cache/$node_archive" | /usr/bin/awk '{ print $1 }')"
[[ -n "$expected" && "$expected" == "$actual" ]] || { print -u2 "Node.js download checksum mismatch"; /bin/rm -f "$cache/$node_archive"; exit 1; }

# 3. Stage the bundle.
/bin/rm -rf "$stage"
/bin/mkdir -p "$app/Contents/MacOS" "$resources/node/bin" "$resources/app" "$resources/LICENSES"
/usr/bin/tar -xzf "$cache/$node_archive" -C "$stage" "node-v$node_version-darwin-arm64/bin/node" "node-v$node_version-darwin-arm64/LICENSE"
/bin/mv "$stage/node-v$node_version-darwin-arm64/bin/node" "$resources/node/bin/node"
/bin/mv "$stage/node-v$node_version-darwin-arm64/LICENSE" "$resources/node/LICENSE"
/bin/rm -rf "$stage/node-v$node_version-darwin-arm64"
/bin/cp "$project_root/LICENSE" "$resources/LICENSES/Growtopia-Offline.txt"
/bin/cp "$project_root/vendor/growtopia-native/LICENSE" "$resources/LICENSES/growtopia-native.txt"
/bin/cp "$project_root/vendor/rusty-enet/LICENSE" "$resources/LICENSES/rusty-enet.txt"

readonly app_root="$resources/app"
/bin/cp "$project_root/package.json" "$project_root/package-lock.json" "$app_root/"
/bin/cp -R "$project_root/src" "$app_root/src"
/bin/mkdir -p "$app_root/tools" "$app_root/runtime/native-build" "$app_root/runtime/native"
for tool in run-offline-lab.sh launch-original-client.sh join-lan.sh find-growtopia-client.sh client-loopback.sb \
            prepare-client-home.mjs setup.mjs growid.mjs; do
  /bin/cp "$project_root/tools/$tool" "$app_root/tools/$tool"
done
/bin/cp "$project_root/runtime/native-build/growtopia-js-darwin-arm64.node" "$app_root/runtime/native-build/"
/bin/cp "$project_root/runtime/native/libgrowtopia_offline.dylib" "$project_root/runtime/native/libgrowtopia_silent.dylib" "$app_root/runtime/native/"
# Production dependencies only, exactly as locked.
(cd "$app_root" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error)
/bin/rm -f "$app_root/package-lock.json"

# 4. Launcher executable, icon and Info.plist.
readonly build_dir="$project_root/runtime/launcher-build"
/bin/mkdir -p "$build_dir/module-cache"
/usr/bin/xcrun swiftc -O -swift-version 5 -target arm64-apple-macosx13.0 \
  -module-cache-path "$build_dir/module-cache" \
  "$project_root/native/offline_launcher.swift" -o "$app/Contents/MacOS/GrowtopiaOffline"
"$app/Contents/MacOS/GrowtopiaOffline" --self-test
readonly iconset="$build_dir/Offline.iconset"
/bin/rm -rf "$iconset"; /bin/mkdir -p "$iconset"
"$app/Contents/MacOS/GrowtopiaOffline" --make-icon "$build_dir/icon.png"
for size in 16 32 128 256 512; do
  /usr/bin/sips -z "$size" "$size" "$build_dir/icon.png" --out "$iconset/icon_${size}x${size}.png" >/dev/null
  /usr/bin/sips -z "$((size * 2))" "$((size * 2))" "$build_dir/icon.png" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
/usr/bin/iconutil -c icns "$iconset" -o "$resources/Offline.icns"
/usr/bin/python3 - "$app" "$version" <<'PY'
import pathlib, plistlib, sys
app, version = sys.argv[1:]
info = {
    'CFBundleName': 'Growtopia Offline',
    'CFBundleDisplayName': 'Growtopia Offline',
    'CFBundleIdentifier': 'io.github.themartiano.growtopia-offline',
    'CFBundleExecutable': 'GrowtopiaOffline',
    'CFBundlePackageType': 'APPL',
    'CFBundleVersion': version,
    'CFBundleShortVersionString': version,
    'CFBundleIconFile': 'Offline.icns',
    'LSMinimumSystemVersion': '13.0',
    'LSArchitecturePriority': ['arm64'],
    'NSHighResolutionCapable': True,
    'NSPrincipalClass': 'NSApplication',
    'NSHumanReadableCopyright': 'Unofficial fan project. Not affiliated with Ubisoft.',
}
with (pathlib.Path(app) / 'Contents' / 'Info.plist').open('wb') as output:
    plistlib.dump(info, output)
PY

# 5. Ad-hoc signature (required on Apple Silicon) and the release zip.
/usr/bin/codesign --force --sign - "$resources/node/bin/node"
/usr/bin/codesign --force --sign - "$app_root/runtime/native-build/growtopia-js-darwin-arm64.node"
/usr/bin/codesign --force --sign - "$app_root/runtime/native/libgrowtopia_offline.dylib" "$app_root/runtime/native/libgrowtopia_silent.dylib"
/usr/bin/codesign --force --sign - "$app"
/usr/bin/codesign --verify --strict "$app"
GROWTOPIA_OFFLINE_HOME="$stage/check-home" "$app/Contents/MacOS/GrowtopiaOffline" --check-installation
/bin/rm -rf "$stage/check-home"
/bin/rm -f "$zip_path"
/usr/bin/ditto -c -k --sequesterRsrc --keepParent "$app" "$zip_path"
print "App: $app"
print "Zip: $zip_path ($(/usr/bin/du -h "$zip_path" | /usr/bin/cut -f1))"
