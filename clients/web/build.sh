#!/usr/bin/env bash
# Builds the web client into clients/web/dist (a static folder: no server-side code).
#
#   clients/web/build.sh                # build
#   clients/web/build.sh --serve [port] # build, then preview at http://localhost:8080/claude-mastery/
#
# Same shared UI (core/ui) and content (content/) as the macOS client, plus the web-only files in
# clients/web/public (PWA manifest, icons). Progress is stored in the browser's localStorage.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT="$(cd "$HERE/../.." && pwd -P)"
OUT="${OUT:-$HERE/dist}"
cd "$ROOT"

command -v node >/dev/null || { echo "build.sh: Node.js 20+ is required" >&2; exit 1; }
[[ -d node_modules ]] || { echo "→ Installing dependencies"; npm ci --no-audit --no-fund; }

echo "→ Validating content"
if ! node core/tools/validate.mjs > /tmp/claude-mastery-validate.$$ 2>&1; then
  tail -20 /tmp/claude-mastery-validate.$$; rm -f /tmp/claude-mastery-validate.$$
  echo "build.sh: content validation failed" >&2; exit 1
fi
rm -f /tmp/claude-mastery-validate.$$

echo "→ Compiling shared content + UI → $OUT"
node core/tools/build.mjs "$OUT" --extra "$HERE/public"
echo "✓ Web client built ($(du -sh "$OUT" | cut -f1))"

if [[ "${1:-}" == "--serve" ]]; then
  PORT="${2:-8080}"
  PREVIEW="$(mktemp -d)"; ln -s "$OUT" "$PREVIEW/claude-mastery"
  echo "→ Preview: http://localhost:$PORT/claude-mastery/  (Ctrl+C to stop)"
  cd "$PREVIEW" && exec python3 -m http.server "$PORT" --bind 127.0.0.1
fi
