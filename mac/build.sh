#!/bin/bash
# Builds "Rabbit Ears.app" and its DMG on an Apple silicon Mac. Everything it needs to run goes inside the app.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"; out="$root/build"; work="$out/work"; app="$out/Rabbit Ears.app"; res="$app/Contents/Resources"
rm -rf "$out"; mkdir -p "$app/Contents/MacOS" "$res/runtime" "$work"
version="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$root/server/package.json")"; echo "Rabbit Ears $version"

echo "Node"
cd "$work"; base=https://nodejs.org/dist/latest-v22.x; curl -fsSL "$base/SHASUMS256.txt" -o sums; name="$(grep -o 'node-v[0-9.]*-darwin-arm64.tar.gz' sums)"
curl -fsSL "$base/$name" -o "$name"; grep " $name\$" sums | shasum -a 256 -c -
tar -xzf "$name" -C "$res/runtime" --strip-components 1; rm -rf "$res/runtime/include" "$res/runtime/share" "$res/runtime/lib/node_modules/corepack" "$res/runtime/bin/corepack" "$res/runtime/"*.md
export PATH="$res/runtime/bin:$PATH"

echo "ffmpeg"
npm init -y >/dev/null; npm install --ignore-scripts --no-audit --no-fund ffmpeg-static@5.3.0; (cd node_modules/ffmpeg-static && npm_config_platform=darwin npm_config_arch=arm64 node install.js)
cp node_modules/ffmpeg-static/ffmpeg "$res/runtime/bin/ffmpeg"; chmod +x "$res/runtime/bin/ffmpeg"; for f in node_modules/ffmpeg-static/ffmpeg.LICENSE node_modules/ffmpeg-static/LICENSE; do [ -f "$f" ] && cp "$f" "$res/ffmpeg-license.txt" && break; done
if otool -L "$res/runtime/bin/ffmpeg" | tail -n +2 | grep -vE '^\s*(/usr/lib|/System)'; then echo "ffmpeg needs something that is not on every Mac"; exit 1; fi
"$res/runtime/bin/ffmpeg" -hide_banner -encoders | grep h264_videotoolbox

echo "Server"
mkdir "$res/server"; cp -R "$root/server/"{server.js,start.sh,package.json,package-lock.json,README.md,lib,public} "$res/server/"
(cd "$res/server" && npm ci --omit=dev --no-audit --no-fund)

echo "App"
swiftc -O -target arm64-apple-macos13 "$root/mac/RabbitEars.swift" -o "$app/Contents/MacOS/Rabbit Ears"
set="$work/icon.iconset"; mkdir "$set"; for s in 16 32 128 256 512; do sips -z $s $s "$root/mac/icon.png" --out "$set/icon_${s}x$s.png" >/dev/null; sips -z $((s*2)) $((s*2)) "$root/mac/icon.png" --out "$set/icon_${s}x$s@2x.png" >/dev/null; done
iconutil -c icns "$set" -o "$res/icon.icns"
sed "s/VERSION/$version/g" "$root/mac/Info.plist" > "$app/Contents/Info.plist"; plutil -lint "$app/Contents/Info.plist"
# Signed for this Mac only, not by an Apple developer, so macOS asks the first time it is opened.
codesign --force --sign - "$app"; codesign --verify --deep --strict "$app"

echo "DMG"
mkdir "$work/dmg"; cp -R "$app" "$work/dmg/"; ln -s /Applications "$work/dmg/Applications"
for i in 1 2 3; do hdiutil create -volname "Rabbit Ears" -srcfolder "$work/dmg" -format UDZO -ov "$out/Rabbit-Ears-$version.dmg" && break; [ $i = 3 ] && exit 1; sleep 5; done
hdiutil verify "$out/Rabbit-Ears-$version.dmg"; ls -lh "$out"
