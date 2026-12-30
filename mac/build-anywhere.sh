#!/bin/bash
# Builds the Apple silicon DMG on Linux, for when no Mac is at hand. On a Mac, use build.sh.
#   bash mac/build-anywhere.sh <work folder>
# Needs node, python3 with ziglang and Pillow, mkfs.hfsplus, rcodesign, and libdmg-hfsplus (HFSPLUS and DMG point at its two tools).
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"; work="$1"; mkdir -p "$work"; work="$(cd "$work" && pwd)"; cd "$work"
app="$work/dmg/Rabbit Ears.app"; res="$app/Contents/Resources"; rm -rf dmg pkg sdk; mkdir -p pkg sdk "$app/Contents/MacOS" "$res/runtime/bin" "$res/runtime/lib/node_modules"
version="$(node -p "require('$root/server/package.json').version")"; echo "Rabbit Ears $version"

echo "== Node, npm and ffmpeg"
get() { mkdir -p "pkg/$2"; [ -f "$2.tgz" ] || mv "$(npm pack --silent "$1")" "$2.tgz"; tar -xzf "$2.tgz" -C "pkg/$2" --strip-components 1; }
get node-bin-darwin-arm64@22.24.0 node; get npm@10.9.4 npm
cp pkg/node/bin/node "$res/runtime/bin/node"; cp pkg/node/LICENSE "$res/node-license.txt"; mv pkg/npm "$res/runtime/lib/node_modules/npm"
printf '#!/bin/sh\nexec "$(dirname "$0")/node" "$(dirname "$0")/../lib/node_modules/npm/bin/npm-cli.js" "$@"\n' > "$res/runtime/bin/npm"
from=https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-darwin-arm64
gunzip -t ff.gz 2>/dev/null || curl -fsSL --retry 5 --retry-all-errors "$from.gz" -o ff.gz; gunzip -c ff.gz > "$res/runtime/bin/ffmpeg"; curl -fsSL "$from.LICENSE" -o "$res/ffmpeg-license.txt" || curl -fsSL "${from%/*}/darwin-arm64.LICENSE" -o "$res/ffmpeg-license.txt"
chmod 755 "$res/runtime/bin/"*

echo "== Server"
mkdir "$res/server"; cp -R "$root/server/"{server.js,main.js,start.sh,package.json,package-lock.json,README.md,lib,public} "$res/server/"
(cd "$res/server" && npm ci --omit=dev --no-audit --no-fund --os=darwin --cpu=arm64); rm -rf "$res/server/node_modules/.bin"
# macOS blocks unsigned Mac libraries outside the app, and the server runs from a copy, so it must not hold any
if find "$res/server" -type f -exec file {} + | grep Mach-O; then echo "The server holds a Mac library"; exit 1; fi

echo "== App"
stub() { mkdir -p "$(dirname "sdk/$1")"; printf -- "--- !tapi-tbd\ntbd-version: 4\ntargets: [ arm64-macos ]\ninstall-name: '%s'\ncurrent-version: 1\ncompatibility-version: 1\nexports:\n  - targets: [ arm64-macos ]\n    symbols: [ _none ]\n...\n" "$2" > "sdk/$1"; }
for f in AppKit:C Foundation:C CoreFoundation:A WebKit:A; do n=${f%:*}; stub "$n.framework/$n.tbd" "/System/Library/Frameworks/$n.framework/Versions/${f#*:}/$n"; done; stub libobjc.tbd /usr/lib/libobjc.A.dylib
exe="$app/Contents/MacOS/Rabbit Ears"
python3 -m ziglang cc -target aarch64-macos.13.0 -DNO_COCOA -Oz -s -fno-objc-arc -Wall "$root/mac/RabbitEars.m" -Fsdk -Lsdk -framework AppKit -framework Foundation -framework CoreFoundation -framework WebKit -lobjc -undefined dynamic_lookup -o "$exe"
python3 -I - "$exe" "$root/mac/icon.png" "$res/icon.icns" <<'P'
import struct, sys
from PIL import Image
b = bytearray(open(sys.argv[1], 'rb').read()); at = 32
for _ in range(struct.unpack_from('<I', b, 16)[0]):
    cmd, size = struct.unpack_from('<II', b, at)
    if cmd == 0x32: struct.pack_into('<I', b, at + 16, 15 << 16)      # built for macOS 13, made with 15
    at += size
open(sys.argv[1], 'wb').write(b)
Image.open(sys.argv[2]).convert('RGBA').resize((1024, 1024), Image.LANCZOS).save(sys.argv[3])
P
sed "s/VERSION/$version/g" "$root/mac/Info.plist" > "$app/Contents/Info.plist"; python3 -I -c "import plistlib,sys;plistlib.load(open(sys.argv[1],'rb'))" "$app/Contents/Info.plist"
# Not signed by an Apple developer, so macOS asks the first time it is opened. Node and ffmpeg keep the signatures they came with.
rcodesign sign --exclude '**/runtime/**' --exclude '**/node_modules/**' "$app"
cmp pkg/node/bin/node "$res/runtime/bin/node"

echo "== DMG"
size=$(( $(du -sm dmg | cut -f1) * 115 / 100 + 20 )); rm -f raw.hfs; truncate -s ${size}M raw.hfs; mkfs.hfsplus -v "Rabbit Ears" raw.hfs >/dev/null
"$HFSPLUS" raw.hfs addall dmg >/dev/null; "$HFSPLUS" raw.hfs symlink "/Applications" /Applications
"$DMG" build raw.hfs "Rabbit-Ears-$version.dmg" >/dev/null 2>&1; ls -lh "Rabbit-Ears-$version.dmg"
