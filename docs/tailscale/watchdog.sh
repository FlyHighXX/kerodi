#!/usr/bin/env bash
# Keep the Kerodi always-on services alive. Intended to be launched at boot by
# boot-start.sh, but safe to run manually too.
#
# The worker owns its push-token list. When a health check fails this script
# logs the crash, asks the local alert helper to notify opted-in devices, and
# restarts the worker. A fresh worker-manual-restart marker suppresses that
# crash path while a controlled deploy is restarting the service.
set -uo pipefail

REPO_DIR="${KERODI_REPO_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
RUN_DIR="${HOME}/.kerodi"
START_SCRIPT="$REPO_DIR/docs/tailscale/start-on-termux.sh"
ALERT_SCRIPT="$REPO_DIR/scripts/freerider-worker-alert.mjs"
INTERVAL="${KERODI_WATCHDOG_INTERVAL_SECONDS:-60}"
HEALTH_TIMEOUT="${KERODI_HEALTH_TIMEOUT_SECONDS:-5}"
HEALTH_URL="${KERODI_HEALTH_URL:-http://127.0.0.1:8787/health}"

STATE_FILE="$RUN_DIR/worker-health-state"
PID_FILE="$RUN_DIR/freerider-worker.pid"
CRASH_LOG="$RUN_DIR/worker-crashes.log"
RESTART_LOG="$RUN_DIR/worker-restarts.log"
WATCHDOG_LOG="$RUN_DIR/watchdog.log"
MANUAL_MARKER="$RUN_DIR/worker-manual-restart"

NODE_BIN="${NODE_BIN:-}"
[ -n "$NODE_BIN" ] || NODE_BIN="$(command -v node 2>/dev/null || true)"
[ -n "$NODE_BIN" ] || [ ! -x /data/data/com.termux/files/usr/bin/node ] ||
  NODE_BIN=/data/data/com.termux/files/usr/bin/node

mkdir -p "$RUN_DIR"

if ! command -v termux-wake-lock >/dev/null 2>&1; then
  echo "termux-wake-lock not available; Android may sleep the host."
fi

if [ ! -f "$START_SCRIPT" ]; then
  echo "Start script not found: $START_SCRIPT" >&2
  exit 1
fi

log() {
  printf '%s %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*" | tee -a "$WATCHDOG_LOG"
}

append_line() {
  local file="$1"
  local message="$2"
  printf '%s %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$message" >>"$file"
}

http_ok() {
  curl -fsS -o /dev/null --max-time "$HEALTH_TIMEOUT" "$1" 2>/dev/null
}

send_alert() {
  local command="$1"
  if [ -f "$ALERT_SCRIPT" ] && [ -n "$NODE_BIN" ]; then
    "$NODE_BIN" "$ALERT_SCRIPT" "$command" >>"$WATCHDOG_LOG" 2>&1 || true
  else
    log "Alert helper unavailable: $ALERT_SCRIPT"
  fi
}

read_state() {
  local state=""
  [ -f "$STATE_FILE" ] && state="$(tr -d '[:space:]' <"$STATE_FILE")"
  printf '%s' "${state:-healthy}"
}

worker_pid() {
  local pid=""
  [ -f "$PID_FILE" ] && pid="$(tr -d '[:space:]' <"$PID_FILE")"
  case "$pid" in
    ''|*[!0-9]*) printf '' ;;
    *) printf '%s' "$pid" ;;
  esac
}

pid_is_worker() {
  local pid="$1"
  [ -n "$pid" ] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  if [ -r "/proc/$pid/cmdline" ]; then
    grep -qa 'freerider-push-worker.mjs' "/proc/$pid/cmdline" 2>/dev/null || return 1
  fi
  return 0
}

manual_restart_active() {
  local modified=0
  local age=999999
  [ -f "$MANUAL_MARKER" ] || return 1
  modified="$(stat -c %Y "$MANUAL_MARKER" 2>/dev/null || printf '0')"
  age=$(( $(date +%s) - modified ))
  [ "$age" -le 120 ]
}

stop_stale_worker() {
  local pid
  local i
  pid="$(worker_pid)"
  if pid_is_worker "$pid"; then
    log "Stopping stale worker pid $pid"
    kill -TERM "$pid" 2>/dev/null || true
    for i in $(seq 1 10); do
      pid_is_worker "$pid" || return 0
      sleep 1
    done
    kill -KILL "$pid" 2>/dev/null || true
    log "Force stopped stale worker pid $pid"
  fi
}

log "Kerodi watchdog started; checking every ${INTERVAL}s."

while true; do
  state="$(read_state)"

  if http_ok "$HEALTH_URL"; then
    if [ "$state" = down ]; then
      append_line "$RESTART_LOG" "worker reachable again after outage"
      log "Worker recovered; sending recovery notification"
      send_alert up
      printf 'healthy\n' >"$STATE_FILE"
    fi
  else
    if manual_restart_active; then
      log "Worker health check failed; controlled restart in progress, skipping"
      sleep "$INTERVAL"
      continue
    fi

    if [ "$state" != down ]; then
      pid="$(worker_pid)"
      append_line "$CRASH_LOG" "worker unreachable (pid ${pid:-unknown})"
      log "Worker unreachable; sending fallback notification"
      printf 'down\n' >"$STATE_FILE"
      send_alert down
    else
      # A token may have been registered after the outage began. The helper
      # deduplicates, so this is a no-op unless a notification is still due.
      send_alert down
    fi

    stop_stale_worker
    log "Running start-on-termux.sh"
    bash "$START_SCRIPT" >>"$WATCHDOG_LOG" 2>&1 || log "start-on-termux.sh failed"
  fi

  sleep "$INTERVAL"
done
