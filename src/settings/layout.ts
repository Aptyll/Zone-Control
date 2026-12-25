import { keyName } from './keys';

/*
 * What is printed on the keys of this player's keyboard, by their place (`KeyboardEvent.code`), to draw it the way it
 * lies in front of them: Z and Y change places on a German one, A and Q on a French one. Chrome and Edge can say so.
 * Elsewhere it starts as a US keyboard and learns from the keys that are pressed.
 */

const US: Record<string, string> = {
  Space: ' ', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Backquote: '`', Backslash: '\\', Comma: ',', Period: '.', Slash: '/',
};
const seen = new Map<string, string>();
const watchers = new Set<() => void>();

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => `Key${c}`);
const usual = (code: string): string => US[code] ?? (/^(Key|Digit).$/.test(code) ? code.slice(-1).toLowerCase() : code);
const character = (code: string): string => seen.get(code) ?? usual(code);

/** The name of the key at this place, as in `keyFor`. */
export const keyAt = (code: string): string => keyName({ key: character(code), code });

/** Calls `f` when a key turns out to be somewhere else. */
export function onLayoutChange(f: () => void): () => void {
  watchers.add(f);
  return () => watchers.delete(f);
}

/** The key at `code` types `key`. Whatever was thought to do so gets what was thought to be here, as on all layouts that swap letters. */
export function learn(code: string, key: string): void {
  const now = key.toLowerCase();
  const before = character(code);
  if (now.length !== 1 || before === now) return;
  const other = [...seen.keys(), ...LETTERS].find((c) => c !== code && character(c) === now);
  seen.set(code, now);
  if (other) seen.set(other, before);
  for (const f of watchers) f();
}

interface LayoutMap { forEach(f: (key: string, code: string) => void): void }

/** Call once when the game starts. */
export function watchLayout(): void {
  const { keyboard } = navigator as { keyboard?: { getLayoutMap?(): Promise<LayoutMap> } };
  keyboard?.getLayoutMap?.().then((map) => {
    map.forEach((key, code) => seen.set(code, key));
    for (const f of watchers) f();
  }, () => {});
  window.addEventListener('keydown', (e) => {
    if (!e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && /^(Key|Semicolon|Quote|Comma|Period)/.test(e.code)) learn(e.code, e.key);
  }, true);
}
