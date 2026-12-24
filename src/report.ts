/**
 * Tells us about errors players hit. Each report is the error, the build and what the machine draws with.
 * No name, no account, no address: whatever is added here must keep it that way.
 *
 * Reports are sent to VITE_ERROR_URL. While the build does not set it (GitHub Pages cannot receive any), nothing is
 * sent, and the crash screen offers the player a copy to pass on.
 */
const MAX_REPORTS = 5; // per visit, so one broken frame cannot flood the log
const MAX_STACK = 2000;

declare const __BUILD__: string;
export const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';

const endpoint: string = import.meta.env?.VITE_ERROR_URL ?? '';

const sent = new Set<string>();
let last = '';
let details: () => Record<string, unknown> = () => ({});

/** True for the first few different errors of a visit. Exported for the test. */
export function firstTime(key: string, seen = sent): boolean {
  if (seen.has(key) || seen.size >= MAX_REPORTS) return false;
  seen.add(key);
  return true;
}

/** The latest report as text, for the player to copy. */
export const lastReport = (): string => last;

export function report(kind: string, err: unknown): void {
  const e = err instanceof Error ? err : new Error(String(err));
  if (!firstTime(`${kind}:${e.message}`)) return;
  let extra: Record<string, unknown> = {};
  try {
    extra = details();
  } catch {
    /* the game may be what broke */
  }
  last = JSON.stringify({
    kind, message: e.message.slice(0, 500), stack: e.stack?.slice(0, MAX_STACK), build: BUILD,
    browser: navigator.userAgent, screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`, ...extra,
  });
  if (!endpoint) return;
  try {
    navigator.sendBeacon(endpoint, last);
  } catch {
    /* nothing more to do */
  }
}

/** Starts listening. `extra` adds facts about the match to each report. */
export function watchErrors(extra: () => Record<string, unknown>): void {
  details = extra;
  window.addEventListener('error', (ev) => {
    // browser extensions throw on our page too; their files are not ours to fix
    if (ev.filename && !ev.filename.startsWith(location.origin)) return;
    if (ev.error || ev.message) report('error', ev.error ?? ev.message);
  });
  window.addEventListener('unhandledrejection', (ev) => report('promise', ev.reason));
  document.addEventListener('webglcontextlost', () => report('graphics', 'WebGL context lost'), true);
}
