#!/usr/bin/env bash
# Build and deploy the Claude Mastery web client on the Ubuntu server, behind Apache, at
# https://carlevato.net/claude-mastery/ with GrapesID sign-in. Run it from the repository checkout ON THE SERVER:
#
#   clients/web/deploy.sh --setup        # first time: .env, build, systemd unit, Apache conf snippet, start
#   clients/web/deploy.sh                # updates: git pull, install deps if they changed, validate, build, restart
#   clients/web/deploy.sh --no-pull      # rebuild and restart the current checkout
#
# Options: --host <name> (default carlevato.net; www. is accepted too), --path <url-path> (default /claude-mastery).
#
# The app runs as the systemd unit `claude-mastery` (override with CM_SERVICE) as the user who owns this checkout,
# listening on 127.0.0.1:$PORT (default 8791; set PORT in clients/web/.env). It serves the built app only to people
# signed in with GrapesID. Apache proxies $path to it through /etc/apache2/conf-available/claude-mastery.conf, so
# your existing carlevato.net site and its certbot HTTPS config are not modified.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"   # clients/web
ROOT="$(cd "$HERE/../.." && pwd -P)"
cd "$ROOT"

HOST="carlevato.net"; URLPATH="/claude-mastery"; SETUP=0; PULL=1
SERVICE="${CM_SERVICE:-claude-mastery}"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --setup) SETUP=1 ;;
    --no-pull) PULL=0 ;;
    --host) HOST="${2:?--host needs a value}"; shift ;;
    --path) URLPATH="${2:?--path needs a value}"; shift ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    *) printf 'deploy: unknown option %s (see --help)\n' "$1" >&2; exit 2 ;;
  esac
  shift
done
URLPATH="/${URLPATH#/}"; URLPATH="${URLPATH%/}"
UNIT="/etc/systemd/system/$SERVICE.service"
CONF_NAME="claude-mastery"
CONF="/etc/apache2/conf-available/$CONF_NAME.conf"
ENV_FILE="$HERE/.env"

log() { printf '\n==> %s\n' "$*"; }
die() { printf 'deploy: %s\n' "$*" >&2; exit 1; }
env_val() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -n1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//' || true; }

# ---------------------------------------------------------------- preflight
[[ "$(uname -s)" == Linux ]] || die "run this on the Ubuntu server, not on your laptop (preview locally with clients/web/build.sh --serve)"
[[ $EUID -ne 0 ]] || die "run as the normal user that owns this checkout (it uses sudo where needed), not as root"
for bin in git node npm curl sudo systemctl apache2ctl openssl; do command -v "$bin" >/dev/null || die "$bin is not installed"; done
NODE="$(command -v node)"
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[[ "$NODE_MAJOR" -ge 20 ]] || die "Node 20+ is required (found $(node -v)). See https://github.com/nodesource/distributions"
[[ -f "$UNIT" || $SETUP == 1 ]] || die "the $SERVICE service isn't installed yet: run clients/web/deploy.sh --setup first"

# ---------------------------------------------------------------- .env (created on --setup; GrapesID settings required)
if [[ ! -f "$ENV_FILE" ]]; then
  [[ $SETUP == 1 ]] || die "$ENV_FILE is missing: run clients/web/deploy.sh --setup"
  log "Creating $ENV_FILE"
  sed -e "s#^PUBLIC_URL=.*#PUBLIC_URL=https://$HOST$URLPATH#" \
      -e "s#^SESSION_SECRET=.*#SESSION_SECRET=$(openssl rand -base64 48 | tr -d '\n/+=' | cut -c1-48)#" \
      "$HERE/.env.example" > "$ENV_FILE"
fi
chmod 600 "$ENV_FILE"
PORT="$(env_val PORT)"; PORT="${PORT:-8791}"
[[ "$PORT" =~ ^[0-9]+$ ]] || die "PORT in $ENV_FILE must be a number"
missing=(); find_missing() { missing=(); for k in GRAPESID_ISSUER GRAPESID_CLIENT_ID GRAPESID_CLIENT_SECRET PUBLIC_URL SESSION_SECRET; do [[ -n "$(env_val $k)" ]] || missing+=("$k"); done; }
set_env() { local tmp; tmp="$(mktemp)"; { grep -v "^$1=" "$ENV_FILE" || true; printf '%s=%s\n' "$1" "$2"; } > "$tmp"; cat "$tmp" > "$ENV_FILE"; rm -f "$tmp"; }
find_missing

# If GrapesID runs on this machine, register the app with it (idempotent: also fixes redirect URIs) and fill in .env.
# GRAPESID_DIR overrides the location (default: ~/projects/grapes-id, then a sibling checkout ../grapes-id).
GID=""
for d in "${GRAPESID_DIR:-}" "$HOME/projects/grapes-id" "$ROOT/../grapes-id"; do
  [[ -n "$d" && -f "$d/scripts/register-app.mjs" ]] && { GID="$(cd "$d" && pwd -P)"; break; }
done
if [[ -n "$GID" ]] && { (( ${#missing[@]} )) || [[ $SETUP == 1 ]]; }; then
  log "Registering the app with the local GrapesID ($GID)"
  # register-app keeps only the origin of the app URL, so the callback and logout URLs must carry the path explicitly
  reg() { (cd "$GID" && node scripts/register-app.mjs claude-mastery "https://$HOST" \
            --callback "$URLPATH/api/auth/grapesid/callback" --logout-redirect "https://$HOST$URLPATH/" --refresh "$@"); }
  OUTPUT="$(reg)" || die "GrapesID registration failed (see above)"
  # the client secret is only shown when the client is created; a client whose secret we don't have gets a new one
  if ! grep -q '^GRAPESID_CLIENT_SECRET=' <<<"$OUTPUT" && [[ -z "$(env_val GRAPESID_CLIENT_SECRET)" ]]; then
    OUTPUT="$(reg --rotate-secret)" || die "GrapesID secret rotation failed"
  fi
  for k in GRAPESID_ISSUER GRAPESID_CLIENT_ID GRAPESID_CLIENT_SECRET; do
    v="$(grep "^$k=" <<<"$OUTPUT" | tail -n1 | cut -d= -f2- || true)"
    [[ -z "$v" ]] || set_env "$k" "$v"
  done
  set_env PUBLIC_URL "https://$HOST$URLPATH"
  find_missing
fi
if (( ${#missing[@]} )); then
  cat >&2 <<MSG
deploy: sign-in is required, but ${missing[*]} $( (( ${#missing[@]} > 1 )) && echo are || echo is ) empty in $ENV_FILE.
  1. On the GrapesID server (~/projects/grapes-id), or set GRAPESID_DIR so this script does it for you:
       scripts/register-app.mjs claude-mastery https://$HOST --callback $URLPATH/api/auth/grapesid/callback --logout-redirect https://$HOST$URLPATH/ --refresh
  2. Paste the printed GRAPESID_ISSUER, GRAPESID_CLIENT_ID, GRAPESID_CLIENT_SECRET and PUBLIC_URL lines into $ENV_FILE
  3. Run this script again (add --no-pull to skip git pull)
Nothing was changed.
MSG
  exit 1
fi
[[ "$(env_val PUBLIC_URL)" == "https://$HOST$URLPATH" ]] || echo "warning: PUBLIC_URL in .env is $(env_val PUBLIC_URL), expected https://$HOST$URLPATH" >&2
# Cloud sync (GrapesCtx) is optional, but all three settings must go together
# (explicit `if`: a function ending in a failing `[[ ]] &&` would return 1 and abort the script under set -e)
count_ctx() { ctx_set=0; local k; for k in GRAPES_CTX_URL GRAPES_CTX_APP_ID GRAPES_CTX_APP_SECRET; do if [[ -n "$(env_val $k)" ]]; then ctx_set=$((ctx_set + 1)); fi; done; }
count_ctx
# CTX-REGISTER-BEGIN
# If GrapesCtx runs on this machine and sync isn't configured yet, register the app with it and fill in .env.
# GRAPES_CTX_DIR overrides the location (default: ~/projects/grapes-apps-ctx, then a sibling checkout ../grapes-apps-ctx).
if (( ctx_set == 0 )); then
  CTX_DIR=""
  for d in "${GRAPES_CTX_DIR:-}" "$HOME/projects/grapes-apps-ctx" "$ROOT/../grapes-apps-ctx"; do
    [[ -n "$d" && -f "$d/scripts/app.sh" ]] && { CTX_DIR="$(cd "$d" && pwd -P)"; break; }
  done
  if [[ -n "$CTX_DIR" ]]; then
    log "Registering the app with the local GrapesCtx ($CTX_DIR)"
    # the secret is only shown when the app is registered; one we don't have is replaced by a new one (rotate)
    if OUTPUT="$(cd "$CTX_DIR" && scripts/app.sh add claude-mastery 2>&1)"; then :
    elif grep -q 'already registered' <<<"$OUTPUT"; then
      OUTPUT="$(cd "$CTX_DIR" && scripts/app.sh rotate claude-mastery 2>&1)" || die "GrapesCtx secret rotation failed: $OUTPUT"
      ctx_domain="$(grep -E '^GRAPES_CTX_DOMAIN=' "$CTX_DIR/.env" 2>/dev/null | tail -n1 | cut -d= -f2- || true)"
      OUTPUT="GRAPES_CTX_URL=https://${ctx_domain:-ctx.carlevato.net}"$'\n'"GRAPES_CTX_APP_ID=claude-mastery"$'\n'"$OUTPUT"
    else die "GrapesCtx registration failed: $OUTPUT"; fi
    for k in GRAPES_CTX_URL GRAPES_CTX_APP_ID GRAPES_CTX_APP_SECRET; do
      v="$(grep "^$k=" <<<"$OUTPUT" | tail -n1 | cut -d= -f2- || true)"
      [[ -z "$v" ]] || set_env "$k" "$v"
    done
    count_ctx
  fi
fi
# CTX-REGISTER-END
if (( ctx_set == 0 )); then
  echo "note: GRAPES_CTX_* are empty in $ENV_FILE, so progress will NOT sync between devices. To enable sync, on the GrapesCtx server run" >&2
  echo "      scripts/app.sh add claude-mastery   and paste the GRAPES_CTX_URL / _APP_ID / _APP_SECRET lines into $ENV_FILE" >&2
  echo "      (or set GRAPES_CTX_DIR to its checkout on this machine and run this script again)" >&2
elif (( ctx_set < 3 )); then die "GRAPES_CTX_URL, GRAPES_CTX_APP_ID and GRAPES_CTX_APP_SECRET must all be set in $ENV_FILE (or none of them)"; fi
mkdir -p "$HERE/data"; chmod 700 "$HERE/data"

if ! systemctl is-active --quiet "$SERVICE" && ss -ltnH "sport = :$PORT" 2>/dev/null | grep -q .; then
  die "port $PORT is already in use by another program. Pick a free one: set PORT=... in $ENV_FILE"
fi

# ---------------------------------------------------------------- code
# commit guard (rejects non-rea-and author emails, strips Claude trailers): active for anything committed from this checkout
git config core.hooksPath .githooks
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

# ---------------------------------------------------------------- build (validates content) + atomic swap
log "Building the web client"
rm -rf "$HERE/dist.next"
OUT="$HERE/dist.next" "$HERE/build.sh"
echo "$AFTER" > "$HERE/dist.next/VERSION"
rm -rf "$HERE/dist.prev"
[[ -d "$HERE/dist" ]] && mv "$HERE/dist" "$HERE/dist.prev"
mv "$HERE/dist.next" "$HERE/dist"
rm -rf "$HERE/dist.prev"

# ---------------------------------------------------------------- systemd unit
log "Checking the systemd unit"
RENDERED="$(mktemp)"; trap 'rm -f "$RENDERED"' EXIT
sed -e "s#__USER__#$(id -un)#g" -e "s#__DIR__#$HERE#g" -e "s#__NODE__#$NODE#g" -e "s#^Environment=PORT=.*#Environment=PORT=$PORT#" \
  "$HERE/deploy/claude-mastery.service" > "$RENDERED"
if ! sudo cmp -s "$RENDERED" "$UNIT" 2>/dev/null; then
  echo "Installing $UNIT"
  sudo install -m 644 "$RENDERED" "$UNIT"
  sudo systemctl daemon-reload
  sudo systemctl enable "$SERVICE" >/dev/null
else
  echo "Up to date"
fi

# ---------------------------------------------------------------- Apache conf (installed on --setup, kept in sync after)
HOST_REGEX="^(www\\.)?$(printf '%s' "$HOST" | sed -e 's/^www\.//' -e 's/\./\\./g')(:[0-9]+)?\$"   # ^(www\.)?carlevato\.net(:[0-9]+)?$
HOST_REGEX_SED="$(printf '%s' "$HOST_REGEX" | sed 's/[\\&#]/\\&/g')"                                 # escaped for the sed replacement
sed -e "s#__URLPATH__#$URLPATH#g" -e "s#__PORT__#$PORT#g" -e "s#__HOST_REGEX__#$HOST_REGEX_SED#g" \
  "$HERE/deploy/apache-claude-mastery.conf" > "$RENDERED"
if ! sudo cmp -s "$RENDERED" "$CONF" 2>/dev/null; then
  log "Installing Apache conf $CONF"
  [[ -f "$CONF" ]] && sudo cp "$CONF" "$CONF.bak.$(date +%Y%m%d%H%M%S)"
  sudo install -m 644 "$RENDERED" "$CONF"
  sudo a2enmod -q proxy proxy_http headers deflate setenvif >/dev/null
  sudo a2enconf -q "$CONF_NAME" >/dev/null
  sudo apache2ctl configtest || die "Apache config test failed; the conf was installed but Apache was NOT reloaded (fix it or: sudo a2disconf $CONF_NAME)"
  sudo systemctl reload apache2
fi

# ---------------------------------------------------------------- restart + health checks
log "Restarting $SERVICE"
sudo systemctl restart "$SERVICE"
for _ in $(seq 1 30); do
  HEALTH="$(curl -fsS "http://127.0.0.1:$PORT$URLPATH/api/health" 2>/dev/null || true)"
  [[ "$HEALTH" == *'"app":"claude-mastery"'* ]] && break
  sleep 1
done
if [[ "$HEALTH" != *'"auth":true'* ]]; then
  echo "Claude Mastery did not become healthy (with sign-in enabled) within 30 seconds. Recent logs:" >&2
  sudo journalctl -u "$SERVICE" -n 30 --no-pager 2>/dev/null || true
  exit 1
fi
echo "Server is up ($AFTER): $HEALTH"
[[ "$HEALTH" == *'"sync":true'* ]] || echo "note: cloud sync is off (GRAPES_CTX_* not configured)"; true

log "Checking https://$HOST$URLPATH/ through Apache"
LOGIN_REDIRECT="$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 10 --resolve "$HOST:443:127.0.0.1" "https://$HOST$URLPATH/" || true)"
if [[ "$LOGIN_REDIRECT" == "302 "*"$URLPATH/login" ]]; then
  echo "✓ Claude Mastery ($AFTER) is live at https://$HOST$URLPATH/ (anonymous visitors are sent to sign-in)"
else
  echo "The service is running, but https://$HOST$URLPATH/ answered: '$LOGIN_REDIRECT' (expected a 302 to $URLPATH/login). Check:" >&2
  echo "  - sudo apache2ctl -S             (is $HOST served by this Apache, with HTTPS?)" >&2
  echo "  - sudo tail -n 30 /var/log/apache2/error.log" >&2
  echo "  - if $HOST has no certificate yet: sudo certbot --apache -d $HOST" >&2
  exit 1
fi
[[ $SETUP == 1 ]] && echo "Open https://$HOST$URLPATH/ and sign in with your GrapesID account."
exit 0
