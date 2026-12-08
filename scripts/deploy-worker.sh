#!/usr/bin/env bash
# Deploy main to the always-on host's Freerider worker.
#
# Intended to run from Jenkins after a push webhook, but safe to run manually.
# The Jenkins job supplies HEAD_SHA from GitHub's push event ($.after). Without
# it, the current origin/main is used.
set -euo pipefail

REPO_DIR="${KERODI_REPO_DIR:-/root/repos/kerodi}"
RUN_DIR="${KERODI_RUN_DIR:-${HOME}/.kerodi}"
DEPLOYED_SHA_FILE="${KERODI_DEPLOYED_SHA_FILE:-${RUN_DIR}/worker-deployed-sha}"
MANUAL_MARKER="${KERODI_MANUAL_RESTART_MARKER:-${RUN_DIR}/worker-manual-restart}"
LOG_FILE="${KERODI_DEPLOY_LOG_FILE:-${RUN_DIR}/worker-deploy.log}"
HEALTH_URL="${KERODI_HEALTH_URL:-http://127.0.0.1:8787/health}"
HEAD_SHA="${HEAD_SHA:-${GIT_COMMIT:-}}"

mkdir -p "$RUN_DIR"
if [ -f "$LOG_FILE" ] && [ "$(wc -c <"$LOG_FILE")" -gt 1048576 ]; then
  : >"$LOG_FILE"
fi

log() {
  printf '%s %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*" | tee -a "$LOG_FILE"
}

fail() {
  log "ERROR: $*"
  exit 1
}

if [ ! -d "$REPO_DIR/.git" ]; then
  fail "repo not found at $REPO_DIR"
fi

if [ -n "$(git -C "$REPO_DIR" status --porcelain)" ]; then
  fail "repo at $REPO_DIR has local changes; refusing to overwrite them"
fi

log "Fetching origin/main"
git -C "$REPO_DIR" fetch --prune origin main

NEW_SHA="$(git -C "$REPO_DIR" rev-parse origin/main)"
if [ -n "$HEAD_SHA" ] && [ "$HEAD_SHA" != "$NEW_SHA" ]; then
  fail "HEAD_SHA $HEAD_SHA does not match origin/main $NEW_SHA"
fi

DEPLOYED_SHA="$(cat "$DEPLOYED_SHA_FILE" 2>/dev/null || true)"
if [ "$DEPLOYED_SHA" = "$NEW_SHA" ]; then
  log "Already deployed $NEW_SHA"
  exit 0
fi

PREV_SHA="$DEPLOYED_SHA"
if [ -z "$PREV_SHA" ] || ! git -C "$REPO_DIR" cat-file -e "${PREV_SHA}^{commit}" 2>/dev/null; then
  PREV_SHA="$(git -C "$REPO_DIR" rev-parse HEAD)"
fi
log "Deploying $NEW_SHA (previous $PREV_SHA)"

log "Fast-forwarding main"
git -C "$REPO_DIR" checkout main
git -C "$REPO_DIR" merge --ff-only origin/main

for file in \
  "$REPO_DIR/scripts/deploy-worker.sh" \
  "$REPO_DIR/scripts/freerider-push-worker.mjs" \
  "$REPO_DIR/scripts/freerider-worker-alert.mjs" \
  "$REPO_DIR/scripts/jenkins-webhook-proxy.mjs" \
  "$REPO_DIR/docs/tailscale/start-on-termux.sh" \
  "$REPO_DIR/docs/tailscale/watchdog.sh" \
  "$REPO_DIR/docs/tailscale/boot-start.sh"; do
  case "$file" in
    *.mjs) node --check "$file" || fail "node --check failed for $file" ;;
    *.sh) bash -n "$file" || fail "bash -n failed for $file" ;;
  esac
done

CHANGED=""
if [ "$PREV_SHA" != "$NEW_SHA" ]; then
  CHANGED="$(git -C "$REPO_DIR" diff --name-only "$PREV_SHA..$NEW_SHA")"
fi

# The worker imports runtime dependencies from node_modules. Reinstall them
# when the lockfile changed (or node_modules is missing) so a dependency
# added on main cannot leave the worker crash-looping on startup.
install_deps=0
if [ ! -d "$REPO_DIR/node_modules" ]; then
  install_deps=1
elif [ -n "$CHANGED" ] && printf '%s\n' "$CHANGED" | grep -Eq '^package(-lock)?\.json$'; then
  install_deps=1
fi
if [ "$install_deps" = 1 ]; then
  log "Installing JS dependencies"
  (cd "$REPO_DIR" && npm ci --ignore-scripts --no-audit --no-fund)
fi

restart_worker=0
restart_proxy=0
restart_watchdog=0
if [ "$PREV_SHA" = "$NEW_SHA" ]; then
  restart_worker=1
else
  if printf '%s\n' "$CHANGED" | grep -Eq '^(scripts/freerider-push-worker\.mjs|docs/tailscale/start-on-termux\.sh)$'; then
    restart_worker=1
  fi
  if printf '%s\n' "$CHANGED" | grep -Eq '^scripts/jenkins-webhook-proxy\.mjs$'; then
    restart_proxy=1
  fi
  if printf '%s\n' "$CHANGED" | grep -Eq '^docs/tailscale/watchdog\.sh$'; then
    restart_watchdog=1
  fi
fi

wait_for_exit() {
  local pid="$1"
  local label="$2"
  local i
  [ -z "$pid" ] && return 0
  for i in $(seq 1 10); do
    if ! kill -0 "$pid" 2>/dev/null; then
      log "$label stopped"
      return 0
    fi
    sleep 1
  done
  kill -KILL "$pid" 2>/dev/null || true
  log "$label did not stop gracefully; force killed"
}

if [ "$restart_worker" = 1 ] || [ "$restart_proxy" = 1 ]; then
  printf '%s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" >"$MANUAL_MARKER"
  log "Marked restart as manual in $MANUAL_MARKER"
fi

if [ "$restart_worker" = 1 ]; then
  pid="$(pgrep -f 'freerider-push-worker\.mjs' | head -n1 || true)"
  if [ -n "$pid" ]; then
    log "Stopping worker pid $pid"
    kill -TERM "$pid"
    wait_for_exit "$pid" "Worker"
  else
    log "Worker was not running"
  fi
fi

if [ "$restart_proxy" = 1 ]; then
  pid="$(pgrep -f 'jenkins-webhook-proxy\.mjs' | head -n1 || true)"
  if [ -n "$pid" ]; then
    log "Stopping webhook proxy pid $pid"
    kill -TERM "$pid"
    wait_for_exit "$pid" "Webhook proxy"
  else
    log "Webhook proxy was not running"
  fi
fi

if [ "$restart_worker" = 1 ] || [ "$restart_proxy" = 1 ]; then
  log "Running start-on-termux.sh"
  bash "$REPO_DIR/docs/tailscale/start-on-termux.sh"
fi

if [ "$restart_watchdog" = 1 ]; then
  pid="$(pgrep -f 'docs/tailscale/watchdog\.sh' | head -n1 || true)"
  if [ -n "$pid" ]; then
    log "Restarting watchdog pid $pid"
    kill -TERM "$pid"
    wait_for_exit "$pid" "Watchdog"
  fi
  nohup env KERODI_REPO_DIR="$REPO_DIR" \
    bash "$REPO_DIR/docs/tailscale/watchdog.sh" >>"$RUN_DIR/watchdog.log" 2>&1 &
  log "Watchdog restarted"
fi

log "Waiting for worker health"
healthy=0
for i in $(seq 1 30); do
  if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then
    healthy=1
    break
  fi
  sleep 1
done
if [ "$healthy" != 1 ]; then
  fail "worker did not become healthy at $HEALTH_URL"
fi

printf '%s\n' "$NEW_SHA" >"$DEPLOYED_SHA_FILE"
log "Deployed $NEW_SHA"
