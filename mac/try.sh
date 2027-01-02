#!/bin/bash
# Installs the DMG the way a person would, opens the app, and checks that it plays, then quits.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"; shots="$root/build/shots"; mkdir -p "$shots" "$HOME/Movies/Rabbit Ears"
arch=x64; dmg="$(ls "$root"/build/x64/*.dmg 2>/dev/null || true)"; [ "$(uname -m)" = arm64 ] && arch=arm64 && dmg="$(ls "$root"/build/*.dmg)"
bin="$root/build/$arch/Rabbit Ears.app/Contents/Resources/runtime/bin"
"$bin/ffmpeg" -loglevel error -y -f lavfi -i testsrc2=s=1280x720:r=30 -f lavfi -i sine=440 -t 120 -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac "$HOME/Movies/Rabbit Ears/Test video.mp4"
vol="$(hdiutil attach -nobrowse "$dmg" | grep -o '/Volumes/.*')"; ls -la "$vol"; cp -R "$vol/Rabbit Ears.app" /Applications/; hdiutil detach "$vol"
"$bin/ffmpeg" -version | head -1; "$bin/node" -v
open "/Applications/Rabbit Ears.app"
get() { curl -fsS -m 3 http://localhost:8081/api/state 2>/dev/null | "$bin/node" -p "const s=JSON.parse(require('fs').readFileSync(0));$1" 2>/dev/null || true; }
for i in $(seq 1 60); do [ "$(get "s.status==='live'&&s.elapsed>3")" = true ] && break; sleep 1; done
sleep 12; echo "after ${i}s: $(get "[s.update.version,s.status,s.playing,Math.round(s.elapsed)+'s','behind '+s.late,s.server.address,s.server.addressState,s.mac].join(' | ')")"
screencapture -x "$shots/screen.png" || true; cat "$HOME/Library/Logs/Rabbit Ears.log"
ps -axo pcpu,command | grep -E "node server|ffmpeg" | grep -v grep | cut -c1-120
ch="$(get s.ch)"; curl -fsS "http://localhost:8080/ch/$ch/live.m3u8" | tail -4
"$bin/ffmpeg" -loglevel error -y -i "http://localhost:8080/ch/$ch/live.m3u8" -frames:v 1 "$shots/viewer.png"
[ "$(get "s.status==='live'&&s.elapsed>10")" = true ] || { echo "NOT PLAYING"; exit 1; }
curl -fsS -X POST -H 'X-Rabbit-Ears: 1' -d '{"type":"updateCheck"}' http://localhost:8081/api/action >/dev/null; echo "update check: $(get s.update.message)"
osascript -e 'tell application "Rabbit Ears" to quit' || pkill -TERM -x "Rabbit Ears"
sleep 6; if pgrep -fl "node server.js|Rabbit Ears.app"; then echo "STILL RUNNING AFTER QUIT"; exit 1; fi; echo "quit cleanly"
# opened again, then the app disappears without quitting properly: the server must not be left behind
open "/Applications/Rabbit Ears.app"; for i in $(seq 1 40); do [ "$(get "s.status")" = live ] && break; sleep 1; done; pkill -KILL -x "Rabbit Ears"; sleep 5
if pgrep -fl "node server.js"; then echo "SERVER LEFT BEHIND"; exit 1; fi; echo "nothing left behind"
