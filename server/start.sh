#!/bin/bash
# Starts Rabbit Ears, restarts it after an update, and puts the old version back if a new one won't start.
main() {
  local app; app="$(cd "$(dirname "$0")" && pwd)" || exit 1
  export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
  local need=()
  command -v node >/dev/null || need+=(node)
  command -v ffmpeg >/dev/null || need+=(ffmpeg)
  if [ ${#need[@]} -gt 0 ]; then
    if command -v brew >/dev/null; then echo "Run this, then start again:  brew install ${need[*]}"
    else echo "Install Homebrew from https://brew.sh, then run:  brew install ${need[*]}"; fi
    exit 1
  fi
  if [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then echo "Node 20 or newer is needed. Run:  brew upgrade node"; exit 1; fi
  export HC_LAUNCHER=1; local fell=0
  while true; do
    cd "$app" || exit 1
    if [ ! -d node_modules/hls.js ] || [ ! -d node_modules/canvaskit-wasm ]; then
      echo "Getting ready, first time only..."
      npm install --ignore-scripts --omit=dev --no-audit --no-fund || exit 1
    fi
    node server.js; local code=$?
    if [ -f "$app/.update-pending" ] && [ $code -ne 75 ] && [ $code -ne 0 ] && [ -d "$app.previous" ]; then
      local bad; bad="$(cat "$app/.update-pending")"
      echo "Version $bad would not start. Putting the previous version back."
      cd / && rm -rf "$app.failed" && mv "$app" "$app.failed" && mv "$app.previous" "$app" && echo "$bad" > "$app/.update-failed" || exit 1
      export NO_OPEN=1
      continue
    fi
    # 134 to 139: it was stopped by a fault of its own. Start again, a few times at most
    if [ $code -ge 134 ] && [ $code -le 139 ] && [ $fell -lt 5 ]; then fell=$((fell + 1)); export NO_OPEN=1; echo "The server stopped by itself ($code). Starting it again..."; sleep 2; continue; fi
    [ $code -eq 75 ] || exit $code
    export NO_OPEN=1
    echo "Starting again..."
  done
}
main "$@"; exit
