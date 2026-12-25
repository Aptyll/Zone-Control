import { cleanName } from '../net/protocol';
import { version } from '../net/session';
import { REPLAY } from './replay';
import type { Tape } from './tape';

/**
 * Replays of the newest matches, in this browser. A long match can take a megabyte, far more than its line in the history,
 * so they have a store of their own and can never push the history out. Without one (some private windows) the last match
 * can still be watched right after it.
 */
const NAME = 'zc-replays';
const STORE = 'tapes';

let opened: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  return (opened ??= new Promise((resolve) => {
    try {
      const ask = indexedDB.open(NAME, 1);
      ask.onupgradeneeded = () => ask.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('at', 'at');
      ask.onsuccess = () => resolve(ask.result);
      ask.onerror = ask.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  }));
}

export async function saveTape(tape: Tape): Promise<void> {
  const db = await open();
  if (!db) return;
  try {
    const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
    store.put(tape);
    const keys = store.index('at').getAllKeys(); // oldest first
    keys.onsuccess = () => keys.result.slice(0, -REPLAY.matches).forEach((id) => store.delete(id));
  } catch {
    // no room: the match is still in the history, only without a replay
  }
}

/** `old`: it was played with other rules, so this version of the game would show another match. */
export async function findTape(id: string): Promise<Tape | 'old' | null> {
  const db = await open();
  const tape = db && await new Promise<Tape | null>((resolve) => {
    const ask = db.transaction(STORE).objectStore(STORE).get(id);
    ask.onsuccess = () => resolve((ask.result as Tape | undefined) ?? null);
    ask.onerror = () => resolve(null);
  });
  if (!tape) return null;
  if (tape.rules !== version) return 'old';
  return { ...tape, names: tape.names.map((n) => (n === null ? null : cleanName(n) || 'Player')) };
}
