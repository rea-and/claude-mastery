#!/bin/zsh
# Builds the macOS client: clients/mac/dist/Claude Mastery.app
#
#   clients/mac/build.sh            # build the app
#   clients/mac/build.sh --open     # build, then launch it
#   clients/mac/build.sh --install  # build, then copy it to /Applications
#
# The app is a native AppKit window hosting the shared UI (core/ui) and the shared course
# content (content/) in a WKWebView. Progress is stored in
# ~/Library/Application Support/Claude Mastery/state.json. Sign-in with GrapesID is required (settings in
# clients/mac/grapesid.conf; the session is kept in the Keychain).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd -P)"
ROOT="$(cd "$HERE/../.." && pwd -P)"
BUILD="$HERE/build"
APP="$HERE/dist/Claude Mastery.app"
cd "$ROOT"

[[ "$(uname -s)" == Darwin ]] || { echo "build.sh: the macOS client must be built on a Mac" >&2; exit 1; }
for bin in node npm swiftc iconutil; do command -v $bin >/dev/null || { echo "build.sh: $bin is required" >&2; exit 1; }; done
[[ -d node_modules ]] || { echo "→ Installing dependencies"; npm ci --no-audit --no-fund; }

echo "→ Validating content"
node core/tools/validate.mjs > "$BUILD.validate.log" 2>&1 || { tail -20 "$BUILD.validate.log"; echo "build.sh: content validation failed" >&2; exit 1; }
rm -f "$BUILD.validate.log"

echo "→ Compiling shared content + UI"
mkdir -p "$BUILD"
node core/tools/build.mjs "$BUILD/www"

echo "→ Compiling native shell"
swiftc -O -o "$BUILD/ClaudeMastery" "$HERE/main.swift" "$HERE/GrapesID.swift" \
  -framework Cocoa -framework WebKit -framework UniformTypeIdentifiers -framework AuthenticationServices

if [[ ! -f "$BUILD/AppIcon.icns" ]]; then
  echo "→ Rendering icon"
  rm -rf "$BUILD/AppIcon.iconset"
  swift "$HERE/make-icon.swift" "$BUILD/AppIcon.iconset"
  iconutil -c icns "$BUILD/AppIcon.iconset" -o "$BUILD/AppIcon.icns"
fi

echo "→ Assembling bundle"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BUILD/ClaudeMastery" "$APP/Contents/MacOS/ClaudeMastery"
cp "$BUILD/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"
rsync -a --delete "$BUILD/www/" "$APP/Contents/Resources/web/"
VERSION="$(node -p "require('./package.json').version")"
# GrapesID sign-in settings (not secrets): clients/mac/grapesid.conf, overridable from the environment
set -a; source "$HERE/grapesid.conf"; set +a
if [[ -z "${GRAPESID_MAC_CLIENT_ID:-}" ]]; then
  echo "⚠ GRAPESID_MAC_CLIENT_ID is empty: the app will build, but sign-in (required) won't work until you register it:" >&2
  echo "    scripts/register-app.mjs claude-mastery-mac --type native --redirect $GRAPESID_MAC_REDIRECT --logout-redirect $GRAPESID_MAC_LOGOUT_REDIRECT" >&2
  echo "  (on the GrapesID server), then put the client id in clients/mac/grapesid.conf and rebuild." >&2
fi
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Claude Mastery</string>
  <key>CFBundleDisplayName</key><string>Claude Mastery</string>
  <key>CFBundleIdentifier</key><string>net.carlevato.claude-mastery</string>
  <key>CFBundleExecutable</key><string>ClaudeMastery</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.education</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>GrapesIDIssuer</key><string>${GRAPESID_ISSUER}</string>
  <key>GrapesIDClientID</key><string>${GRAPESID_MAC_CLIENT_ID:-}</string>
  <key>GrapesIDRedirectURI</key><string>${GRAPESID_MAC_REDIRECT}</string>
  <key>GrapesIDLogoutRedirectURI</key><string>${GRAPESID_MAC_LOGOUT_REDIRECT}</string>
  <key>CMSyncURL</key><string>${CM_SYNC_URL:-}</string>
</dict></plist>
PLIST
codesign --force --deep -s - "$APP" >/dev/null 2>&1 || true
echo "✓ Built $APP"

case "${1:-}" in
  --open) open "$APP" ;;
  --install) rm -rf "/Applications/Claude Mastery.app"; cp -R "$APP" /Applications/ && echo "✓ Installed to /Applications" ;;
esac
