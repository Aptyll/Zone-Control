/**
 * What the game remembers about the player between visits. It is kept in this browser: there is no account, and nothing
 * is sent anywhere. Everything about the player goes through this file, so that accounts can be added in one place.
 */

/** Private windows and full or blocked storage are normal: the game then remembers things until the page closes. */
export function recall(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** False when the browser did not take it. */
export function keep(key: string, text: string): boolean {
  try {
    localStorage.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

/** Whether the browser keeps anything at all. */
export function canKeep(): boolean {
  const kept = keep('zc-test', '1');
  forget('zc-test');
  return kept;
}

export function forget(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* nothing was kept either */
  }
}

/** The data in a stored text, or undefined when there is none or it is damaged. */
export function parse(text: string | null): unknown {
  try {
    return text === null ? undefined : (JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
}

const all = new Map<string, Saved<unknown>>();

/** One saved thing, such as the list of matches. Keys start with `zc-` and are never renamed or used for something else. */
export class Saved<T> {
  private text: string | null = null;
  private current: T;
  private readonly watchers = new Set<(value: T) => void>();

  /**
   * `clean` makes a valid value out of whatever was stored: undefined on a first visit, and otherwise perhaps damaged
   * or from an older version of the game.
   */
  constructor(readonly key: string, private readonly clean: (data: unknown) => T) {
    this.text = recall(key);
    this.current = clean(parse(this.text));
    all.set(key, this as Saved<unknown>);
  }

  get value(): T {
    return this.current;
  }

  /**
   * Changes the value and saves it. `change` gets the newest one, because another tab may have saved something since.
   * False when the browser did not keep it. The new value then counts until the page closes.
   */
  update(change: (now: T) => T): boolean {
    this.read();
    this.current = change(this.current);
    const text = JSON.stringify(this.current);
    const kept = keep(this.key, text);
    if (kept) this.text = text;
    this.tell();
    return kept;
  }

  /** Calls `f` after every change. Returns a function that stops it. */
  watch(f: (value: T) => void): () => void {
    this.watchers.add(f);
    return () => this.watchers.delete(f);
  }

  /** Another tab saved something. */
  refresh(): void {
    if (this.read()) this.tell();
  }

  private read(): boolean {
    const text = recall(this.key);
    if (text === this.text) return false;
    this.text = text;
    this.current = this.clean(parse(text));
    return true;
  }

  private tell(): void {
    for (const f of [...this.watchers]) f(this.current); // a copy, because a watcher may start another one
  }
}

if (typeof window !== 'undefined') window.addEventListener('storage', (e) => (e.key === null ? [...all.values()] : [all.get(e.key)]).forEach((s) => s?.refresh()));
