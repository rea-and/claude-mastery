#!/usr/bin/env bash
# Build and publish the Claude Mastery web client on the Ubuntu server, behind Apache, at
# https://carlevato.net/claude-mastery/. Run it from the repository checkout ON THE SERVER:
#
#   clients/web/deploy.sh --setup        # first time: build, publish, install + enable the Apache conf snippet
#   clients/web/deploy.sh                # updates: git pull, install deps if they changed, validate, build, publish
#   clients/web/deploy.sh --no-pull      # rebuild and publish the current checkout
#
# Options: --host <name> (default carlevato.net, www. is accepted too), --path <url-path> (default /claude-mastery).
# Environment: WEBROOT (default /var/www/claude-mastery).
#
# The app is static (progress lives in each browser's localStorage), so there is no service to run: Apache
# serves the built folder through an Alias defined in /etc/apache2/conf-available/claude-mastery.conf.
# Your existing carlevato.net site and its certbot HTTPS config are not modified.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT="$(cd "$HERE/../.." && pwd -P)"
cd "$ROOT"

HOST="carlevato.net"; URLPATH="/claude-mastery"; WEBROOT="${WEBROOT:-/var/www/claude-mastery}"
SETUP=0; PULL=1
while [[ $# -gt 0 ]]; do
  case "$1" in
    --setup) SETUP=1 ;;
    --no-pull) PULL=0 ;;
    --host) HOST="${2:?--host needs a value}"; shift ;;
    --path) URLPATH="${2:?--path needs a value}"; shift ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) printf 'deploy: unknown option %s (see --help)\n' "$1" >&2; exit 2 ;;
  esac
  shift
done
URLPATH="/${URLPATH#/}"; URLPATH="${URLPATH%/}"
CONF_NAME="claude-mastery"
CONF="/etc/apache2/conf-available/$CONF_NAME.conf"

log() { printf '\n==> %s\n' "$*"; }
die() { printf 'deploy: %s\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------- preflight
[[ "$(uname -s)" == Linux ]] || die "run this on the Ubuntu server, not on your laptop (preview locally with clients/web/build.sh --serve)"
[[ $EUID -ne 0 ]] || die "run as the normal user that owns this checkout (it uses sudo where needed), not as root"
for bin in git node npm curl rsync sudo apache2ctl; do command -v "$bin" >/dev/null || die "$bin is not installed"; done
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[[ "$NODE_MAJOR" -ge 20 ]] || die "Node 20+ is required (found $(node -v)). See https://github.com/nodesource/distributions"
[[ "$WEBROOT" == /* && "$WEBROOT" != "/" ]] || die "WEBROOT must be an absolute path (got '$WEBROOT')"
[[ -f "$CONF" || $SETUP == 1 ]] || die "the Apache conf isn't installed yet: run clients/web/deploy.sh --setup first"

# ---------------------------------------------------------------- code
if [[ $PULL == 1 ]]; then
  [[ -z "$(git status --porcelain --untracked-files=no)" ]] || die "the working tree has local changes; commit or stash them first"
  log "Pulling latest changes"
  LOCK_BEFORE="$(git hash-object package-lock.json)"
  BEFORE="$(git rev-parse --short HEAD)"
  git pull --ff-only
  AFTER="$(git rev-parse --short HEAD)"
  echo "$BEFORE -> $AFTER"
else
  LOCK_BEFORE=""
  AFTER="$(git rev-parse --short HEAD 2>/dev/null || echo local)"
fi
if [[ "$LOCK_BEFORE" != "$(git hash-object package-lock.json)" || ! -d node_modules ]]; then
  log "Installing dependencies"
  npm ci --no-audit --no-fund
fi

# ---------------------------------------------------------------- build (validates content first)
log "Building the web client"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
OUT="$STAGE/www" "$HERE/build.sh"
echo "$AFTER" > "$STAGE/www/VERSION"

# ---------------------------------------------------------------- publish (atomic swap)
log "Publishing to $WEBROOT"
sudo mkdir -p "$(dirname "$WEBROOT")"
sudo rm -rf "$WEBROOT.next" "$WEBROOT.prev"
sudo rsync -a --delete --chmod=D755,F644 "$STAGE/www/" "$WEBROOT.next/"
sudo chown -R root:root "$WEBROOT.next"
[[ -d "$WEBROOT" ]] && sudo mv "$WEBROOT" "$WEBROOT.prev"
sudo mv "$WEBROOT.next" "$WEBROOT"
sudo rm -rf "$WEBROOT.prev"

# ---------------------------------------------------------------- Apache conf (installed on --setup, kept in sync after)
HOST_REGEX="^(www\\.)?$(printf '%s' "$HOST" | sed -e 's/^www\.//' -e 's/\./\\./g')(:[0-9]+)?\$"   # ^(www\.)?carlevato\.net(:[0-9]+)?$
HOST_REGEX_SED="$(printf '%s' "$HOST_REGEX" | sed 's/[\\&#]/\\&/g')"                                 # escaped for the sed replacement
RENDERED="$STAGE/apache.conf"
sed -e "s#__WEBROOT__#$WEBROOT#g" -e "s#__URLPATH__#$URLPATH#g" -e "s#__HOST_REGEX__#$HOST_REGEX_SED#g" \
  "$HERE/deploy/apache-claude-mastery.conf" > "$RENDERED"
if ! sudo cmp -s "$RENDERED" "$CONF" 2>/dev/null; then
  log "Installing Apache conf $CONF"
  [[ -f "$CONF" ]] && sudo cp "$CONF" "$CONF.bak.$(date +%Y%m%d%H%M%S)"
  sudo install -m 644 "$RENDERED" "$CONF"
  sudo a2enmod -q alias headers deflate >/dev/null
  sudo a2enconf -q "$CONF_NAME" >/dev/null
  if ! sudo apache2ctl configtest; then
    die "Apache config test failed; the conf was installed but Apache was NOT reloaded (fix it or: sudo a2disconf $CONF_NAME)"
  fi
  sudo systemctl reload apache2
fi

# ---------------------------------------------------------------- health check
log "Checking https://$HOST$URLPATH/"
check() { curl -fsSL --max-time 10 "$@" 2>/dev/null | grep -q '<title>Claude Mastery</title>'; }
if check --resolve "$HOST:443:127.0.0.1" "https://$HOST$URLPATH/"; then
  echo "✓ Claude Mastery ($AFTER) is live at https://$HOST$URLPATH/"
elif check -H "Host: $HOST" "http://127.0.0.1$URLPATH/"; then
  echo "✓ Claude Mastery ($AFTER) is live at http://$HOST$URLPATH/"
  echo "  (HTTPS didn't answer locally; if $HOST has no certificate yet: sudo certbot --apache -d $HOST)"
else
  echo "Published to $WEBROOT, but $URLPATH/ did not answer on this host. Check:" >&2
  echo "  - sudo apache2ctl -S        (is $HOST served by this Apache?)" >&2
  echo "  - sudo tail -n 30 /var/log/apache2/error.log" >&2
  exit 1
fi
