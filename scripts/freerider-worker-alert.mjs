#!/usr/bin/env node
/**
 * Send watchdog-owned worker-down/recovery pushes to devices that opted in.
 * Called only by the local watchdog; there is no public HTTP endpoint.
 */

import { readFile, writeFile } from 'node:fs/promises';

const RUN_DIR = process.env.KERODI_RUN_DIR ?? `${process.env.HOME ?? '.'}/.kerodi`;
const ALERTS_FILE =
  process.env.WORKER_ALERTS_FILE ?? `${RUN_DIR}/worker-alerts.json`;
const LOG_FILE = process.env.WORKER_ALERTS_LOG_FILE ?? `${RUN_DIR}/worker-alerts.log`;
const EXPO_PUSH_URL = process.env.EXPO_PUSH_URL ?? 'https://api.expo.dev/v2/push/send';

function emptyState() {
  return { tokens: [], downSince: null, notifiedDown: false };
}

async function readState() {
  try {
    const parsed = JSON.parse(await readFile(ALERTS_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return emptyState();
    return {
      tokens: Array.isArray(parsed.tokens)
        ? parsed.tokens.filter((token) => typeof token === 'string').slice(0, 100)
        : [],
      downSince: Number.isFinite(parsed.downSince) ? parsed.downSince : null,
      notifiedDown: parsed.notifiedDown === true,
    };
  } catch {
    return emptyState();
  }
}

async function writeState(state) {
  await writeFile(ALERTS_FILE, JSON.stringify(state));
}

async function appendLog(message) {
  const line = `${new Date().toISOString()} ${message}\n`;
  try {
    const previous = await readFile(LOG_FILE, 'utf8').catch(() => '');
    const lines = [...previous.split('\n').filter(Boolean), line.trim()].slice(-200);
    await writeFile(LOG_FILE, `${lines.join('\n')}\n`);
  } catch {}
}

async function sendPush(token, title, body, kind) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        to: token,
        title,
        body,
        sound: 'default',
        channelId: 'worker',
        data: { kind },
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.errors?.length) {
      throw new Error(`Expo push failed: ${JSON.stringify(payload.errors ?? response.status)}`);
    }
    return true;
  } finally {
    clearTimeout(timer);
  }
}

async function notify(state, title, body, kind) {
  await appendLog(`${kind}: ${title} — ${body}`);
  for (const token of state.tokens) {
    try {
      await sendPush(token, title, body, kind);
      await appendLog(`${kind}: push sent (${token.slice(0, 24)}…)`);
    } catch (error) {
      await appendLog(
        `${kind}: push failed (${token.slice(0, 24)}…): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

const command = process.argv[2] ?? 'status';
const state = await readState();

if (command === 'status') {
  process.stdout.write(`${JSON.stringify(state)}\n`);
} else if (command === 'down') {
  const started = state.downSince ?? Date.now();
  if (state.downSince === null) await appendLog('down: worker unreachable detected');
  const next = { ...state, downSince: started };
  if (!state.notifiedDown) {
    await notify(
      next,
      'Worker unreachable',
      'Freerider routes may be stale. The watchdog will try to restart the worker.',
      'worker-down',
    );
    next.notifiedDown = state.tokens.length > 0;
  }
  await writeState(next);
} else if (command === 'up') {
  if (state.downSince === null) {
    process.stdout.write(`${JSON.stringify(state)}\n`);
  } else {
    await appendLog('up: worker reachable again');
    await notify(
      state,
      'Worker reachable again',
      'Freerider route updates have resumed.',
      'worker-up',
    );
    await writeState(emptyState());
  }
} else {
  console.error(`Usage: freerider-worker-alert.mjs <down|up|status> (got ${command})`);
  process.exit(1);
}
