#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${TARGET:-unko}"
SSH_PORT="${SSH_PORT:-}"
RELEASE_SHA="${RELEASE_SHA:-${GITHUB_SHA:-$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || date -u +%Y%m%d%H%M%S)}}"

SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=10)
if [[ -n "$SSH_PORT" ]]; then
  SSH_OPTS+=(-p "$SSH_PORT")
fi

for required in \
  "$ROOT_DIR/.cloudflare/output/v1/workers/default/worker.config.json" \
  "$ROOT_DIR/.cloudflare/output/v1/workers/default/bundle" \
  "$ROOT_DIR/.cloudflare/output/v1/workers/default/assets" \
  "$ROOT_DIR/db/migrations" \
  "$ROOT_DIR/scripts/serve-workerd.mjs" \
  "$ROOT_DIR/package.json" \
  "$ROOT_DIR/pnpm-lock.yaml" \
  "$ROOT_DIR/deploy/highschoolanalysis.service"; do
  if [[ ! -e "$required" ]]; then
    echo "Error: missing required build/deploy artifact: $required" >&2
    echo "Run 'pnpm build' before deploying." >&2
    exit 1
  fi
done

MINIFLARE_SPEC="$(node -e '
const fs = require("node:fs");
const pkg = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const ver = pkg.dependencies?.miniflare;
if (!ver) process.exit(1);
process.stdout.write("miniflare@" + ver);
' "$ROOT_DIR/package.json")"

echo "Uploading release $RELEASE_SHA to $TARGET..."
tar -C "$ROOT_DIR" -czf - \
  .cloudflare/output/v1/workers/default \
  db/migrations \
  scripts/serve-workerd.mjs \
  package.json \
  pnpm-lock.yaml \
  deploy/highschoolanalysis.service \
| ssh "${SSH_OPTS[@]}" "$TARGET" "mkdir -p \"\$HOME/apps/highschoolanalysis/releases/$RELEASE_SHA\" && tar -xzf - -C \"\$HOME/apps/highschoolanalysis/releases/$RELEASE_SHA\""

echo "Activating release $RELEASE_SHA ($MINIFLARE_SPEC)..."
ssh "${SSH_OPTS[@]}" "$TARGET" "RELEASE_SHA='$RELEASE_SHA' MINIFLARE_SPEC='$MINIFLARE_SPEC' bash -s" <<'EOF'
set -euo pipefail

APP_ROOT="$HOME/apps/highschoolanalysis"
RELEASE_DIR="$APP_ROOT/releases/$RELEASE_SHA"
SHARED_DIR="$APP_ROOT/shared"
SYSTEMD_USER_DIR="$HOME/.config/systemd/user"

mkdir -p "$RELEASE_DIR" "$SHARED_DIR/data" "$SYSTEMD_USER_DIR"

# Install production miniflare runtime into shared/node_modules if missing or version changed.
MARKER_FILE="$SHARED_DIR/.miniflare-spec"
if [[ ! -d "$SHARED_DIR/node_modules/miniflare" ]] || [[ "$(cat "$MARKER_FILE" 2>/dev/null || true)" != "$MINIFLARE_SPEC" ]]; then
  echo "Installing $MINIFLARE_SPEC into $SHARED_DIR..."
  npm install --prefix "$SHARED_DIR" --no-save --omit=dev --no-audit --no-fund "$MINIFLARE_SPEC"
  printf '%s\n' "$MINIFLARE_SPEC" > "$MARKER_FILE"
fi

ln -sfn "$SHARED_DIR/node_modules" "$RELEASE_DIR/node_modules"
ln -sfn "$SHARED_DIR/data" "$RELEASE_DIR/.data"
ln -sfn "$RELEASE_DIR" "$APP_ROOT/current"

cp "$RELEASE_DIR/deploy/highschoolanalysis.service" "$SYSTEMD_USER_DIR/highschoolanalysis.service"

LINGER_STATE="$(loginctl show-user "$USER" -p Linger --value 2>/dev/null || echo "unknown")"
if [[ "$LINGER_STATE" != "yes" ]]; then
  echo "WARNING: systemd user lingering is '$LINGER_STATE' for $USER." >&2
  echo "Run once on the host so highschoolanalysis survives logout/reboot:" >&2
  echo "  sudo loginctl enable-linger $USER" >&2
fi

export XDG_RUNTIME_DIR="/run/user/$(id -u)"
systemctl --user daemon-reload
systemctl --user enable --now highschoolanalysis.service
systemctl --user restart highschoolanalysis.service

echo "Waiting for http://127.0.0.1:8788/api/health..."
for i in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:8788/api/health >/dev/null 2>&1; then
    echo "Health check passed!"
    curl -fsS http://127.0.0.1:8788/api/health
    echo
    # Keep the 5 most recent releases.
    ls -1dt "$APP_ROOT/releases"/* 2>/dev/null | tail -n +6 | xargs -r rm -rf --
    exit 0
  fi
  sleep 1
done

echo "Error: health check failed after 20s" >&2
systemctl --user status highschoolanalysis.service --no-pager || true
journalctl --user -u highschoolanalysis.service -n 40 --no-pager || true
exit 1
EOF
