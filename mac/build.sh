#!/bin/bash
# Builds "Rabbit Ears.app" and its DMG. Everything it needs to run goes inside the app.
#   bash mac/build.sh          for this Mac (an Intel Mac also makes the Apple silicon one)
#   bash mac/build.sh arm64    for Apple silicon      bash mac/build.sh x64    for Intel
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"; host=x64; [ "$(uname -m)" = arm64 ] && host=arm64; arch="${1:-$host}"
out="$root/build/$arch"; work="$out/work"; app="$out/Rabbit Ears.app"; res="$app/Contents/Resources"
rm -rf "$out"; mkdir -p "$app/Contents/MacOS" "$res/runtime" "$work"
version="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$root/server/package.json")"; echo "Rabbit Ears $version for $arch, on $host"

echo "== Node"
cd "$work"; base=https://nodejs.org/dist/latest-v22.x; curl -fsSL "$base/SHASUMS256.txt" -o sums
fetch() { local n; n="$(grep -o "node-v[0-9.]*-darwin-$1.tar.gz" sums)"; curl -fsSL "$base/$n" -o "$n"; grep " $n\$" sums | shasum -a 256 -c - >&2; mkdir -p "$2"; tar -xzf "$n" -C "$2" --strip-components 1; }
fetch "$arch" "$res/runtime"; rm -rf "$res/runtime/include" "$res/runtime/share" "$res/runtime/lib/node_modules/corepack" "$res/runtime/bin/corepack" "$res/runtime/"*.md
if [ "$arch" = "$host" ]; then export PATH="$res/runtime/bin:$PATH"; else fetch "$host" "$work/node"; export PATH="$work/node/bin:$PATH"; fi

echo "== ffmpeg"
npm init -y >/dev/null; npm install --ignore-scripts --no-audit --no-fund ffmpeg-static@5.3.0; (cd node_modules/ffmpeg-static && npm_config_platform=darwin npm_config_arch="$arch" node install.js)
ff="$res/runtime/bin/ffmpeg"; cp node_modules/ffmpeg-static/ffmpeg "$ff"; chmod +x "$ff"; for f in node_modules/ffmpeg-static/ffmpeg.LICENSE node_modules/ffmpeg-static/LICENSE; do [ -f "$f" ] && cp "$f" "$res/ffmpeg-license.txt" && break; done
file "$ff"; if otool -L "$ff" | tail -n +2 | grep -vE '^[[:space:]]*(/usr/lib|/System)'; then echo "ffmpeg needs something that is not on every Mac"; exit 1; fi
grep -aq h264_videotoolbox "$ff" && echo "has the Mac's own video encoder" || echo "WARNING: no videotoolbox"

echo "== Server"
mkdir "$res/server"; cp -R "$root/server/"{server.js,main.js,start.sh,package.json,package-lock.json,README.md,lib,public} "$res/server/"
(cd "$res/server" && npm ci --omit=dev --no-audit --no-fund --os=darwin --cpu="$arch")
# macOS blocks unsigned Mac libraries outside the app, and the server runs from a copy, so it must not hold any
if find "$res/server" -type f -exec file {} + | grep Mach-O; then echo "The server holds a Mac library"; exit 1; fi

echo "== App"
target=arm64; [ "$arch" = x64 ] && target=x86_64
clang -O2 -Wall -target "$target-apple-macos13" -framework Cocoa -framework WebKit "$root/mac/RabbitEars.m" -o "$app/Contents/MacOS/Rabbit Ears"
set="$work/icon.iconset"; mkdir "$set"; for s in 16 32 128 256 512; do sips -z $s $s "$root/mac/icon.png" --out "$set/icon_${s}x$s.png" >/dev/null; sips -z $((s*2)) $((s*2)) "$root/mac/icon.png" --out "$set/icon_${s}x$s@2x.png" >/dev/null; done
iconutil -c icns "$set" -o "$res/icon.icns"
sed "s/VERSION/$version/g" "$root/mac/Info.plist" > "$app/Contents/Info.plist"; plutil -lint "$app/Contents/Info.plist"
# Not signed by an Apple developer, so macOS asks the first time it is opened.
codesign --force --sign - "$app"; codesign --verify --deep --strict "$app"

echo "== DMG"
dmg="$root/build/Rabbit-Ears-$version.dmg"; [ "$arch" = x64 ] && dmg="$out/Rabbit-Ears-$version-Intel.dmg"
mkdir "$work/dmg"; cp -R "$app" "$work/dmg/"; ln -s /Applications "$work/dmg/Applications"
for i in 1 2 3; do hdiutil create -volname "Rabbit Ears" -srcfolder "$work/dmg" -format UDZO -ov "$dmg" && break; [ $i = 3 ] && exit 1; sleep 5; done
hdiutil verify "$dmg"; ls -lh "$dmg"
if [ $# = 0 ] && [ "$host" = x64 ]; then bash "$root/mac/build.sh" arm64; fi
