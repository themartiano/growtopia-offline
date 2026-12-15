#!/bin/zsh
set -euo pipefail

readonly project_root="${0:A:h:h}"
readonly app_path="$project_root/Growtopia Offline.app"
readonly build_dir="$project_root/runtime/launcher-build"
readonly node_path="$(command -v node)"
if [[ -z "${DEVELOPER_DIR:-}" && -d /Library/Developer/CommandLineTools ]]; then
  export DEVELOPER_DIR=/Library/Developer/CommandLineTools
fi

[[ -n "$node_path" ]] || { print -u2 "Node.js is required to build this local launcher."; exit 1; }
/bin/mkdir -p "$build_dir/module-cache" "$app_path/Contents/MacOS" "$app_path/Contents/Resources"
/usr/bin/xcrun swiftc -O -swift-version 5 -target arm64-apple-macosx13.0 \
  -module-cache-path "$build_dir/module-cache" \
  "$project_root/native/offline_launcher.swift" -o "$build_dir/GrowtopiaOffline"
/bin/cp "$build_dir/GrowtopiaOffline" "$app_path/Contents/MacOS/GrowtopiaOffline"

/usr/bin/python3 - "$app_path" "$project_root" "$node_path" <<'PY'
import pathlib, plistlib, sys
app, root, node = sys.argv[1:]
info = {
    'CFBundleName': 'Growtopia Offline',
    'CFBundleDisplayName': 'Growtopia Offline',
    'CFBundleIdentifier': 'local.growtopia.offline-launcher',
    'CFBundleExecutable': 'GrowtopiaOffline',
    'CFBundlePackageType': 'APPL',
    'CFBundleVersion': '1',
    'CFBundleShortVersionString': '1.0',
    'CFBundleIconFile': 'Offline.icns',
    'LSMinimumSystemVersion': '13.0',
    'NSHighResolutionCapable': True,
    'NSPrincipalClass': 'NSApplication',
    'OfflineProjectRoot': root,
    'OfflineNodePath': node,
}
with (pathlib.Path(app) / 'Contents' / 'Info.plist').open('wb') as output:
    plistlib.dump(info, output)
PY

readonly iconset="$build_dir/Offline.iconset"
/bin/rm -rf "$iconset"
/bin/mkdir -p "$iconset"
"$build_dir/GrowtopiaOffline" --make-icon "$build_dir/icon.png"
for size in 16 32 128 256 512; do
  /usr/bin/sips -z "$size" "$size" "$build_dir/icon.png" --out "$iconset/icon_${size}x${size}.png" >/dev/null
  /usr/bin/sips -z "$((size * 2))" "$((size * 2))" "$build_dir/icon.png" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
if ! /usr/bin/iconutil -c icns "$iconset" -o "$app_path/Contents/Resources/Offline.icns" 2>/dev/null; then
  /usr/bin/python3 - "$iconset" "$app_path/Contents/Resources/Offline.icns" <<'PY'
import pathlib, struct, sys

iconset, output = map(pathlib.Path, sys.argv[1:])
entries = (
    ('icp4', 'icon_16x16.png'),
    ('icp5', 'icon_32x32.png'),
    ('icp6', 'icon_32x32@2x.png'),
    ('ic07', 'icon_128x128.png'),
    ('ic08', 'icon_256x256.png'),
    ('ic09', 'icon_512x512.png'),
    ('ic10', 'icon_512x512@2x.png'),
)
chunks = []
for kind, filename in entries:
    payload = (iconset / filename).read_bytes()
    chunks.append(kind.encode('ascii') + struct.pack('>I', len(payload) + 8) + payload)
body = b''.join(chunks)
output.write_bytes(b'icns' + struct.pack('>I', len(body) + 8) + body)
PY
fi
"$project_root/tools/build-offline-override.sh" >/dev/null
"$project_root/tools/build-offline-audio.sh" >/dev/null
/usr/bin/codesign --force --sign - "$app_path"
/usr/bin/codesign --verify --deep --strict "$app_path"
/usr/bin/plutil -lint "$app_path/Contents/Info.plist"
"$app_path/Contents/MacOS/GrowtopiaOffline" --self-test
"$app_path/Contents/MacOS/GrowtopiaOffline" --check-installation
print "$app_path"
