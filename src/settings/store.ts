/**
 * Player settings: what each one is, its value, and remembering it between visits. No DOM and no game code in here.
 *
 * To add a setting, declare it in `list.ts`. That is all: it shows up on the settings screen, is saved, and can be
 * reset. Code that needs it reads `setting.value`, or follows changes with `setting.watch(fn)`.
 */

export type Section = 'display' | 'sound' | 'camera' | 'keys' | 'access';

/** Tabs of the settings screen, in order. A tab without settings is not shown. */
export const SECTIONS: Array<{ id: Section; name: string }> = [
  { id: 'display', name: 'Display' },
  { id: 'sound', name: 'Sound' },
  { id: 'camera', name: 'Camera' },
  { id: 'keys', name: 'Hotkeys' },
  { id: 'access', name: 'Accessibility' },
];

interface Common<T> {
  /** Name in storage. Never reuse or rename one. */
  id: string;
  section: Section;
  label: string;
  /** One short sentence under the label, only when the label does not say it all. */
  hint?: string;
  default: T;
  /** Return false to leave it off the screen, for example where the browser cannot do it. */
  available?: () => boolean;
}

export interface ToggleDef extends Common<boolean> {}

export interface SliderDef extends Common<number> {
  min: number;
  max: number;
  step: number;
  /** Text next to the slider. Percent by default, where 1 is 100%. */
  format?: (v: number) => string;
}

export interface ChoiceDef<T extends string> extends Common<T> {
  options: Array<{ value: T; label: string; /** Small color samples. */ colors?: string[] }>;
}

export type Control =
  | { kind: 'toggle' }
  | { kind: 'slider'; min: number; max: number; step: number; format: (v: number) => string }
  | { kind: 'choice'; options: ChoiceDef<string>['options'] };

const KEY = 'zc-settings';

function load(): Record<string, unknown> {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  } catch {
    return {}; // storage blocked or damaged: play with the defaults
  }
}

/** Only what the player changed is saved, so a better default reaches everyone who never touched it. */
const saved = load();

export function savedValue(id: string): unknown {
  return saved[id];
}

export function saveValue(id: string, value: unknown): void {
  if (value === undefined) delete saved[id];
  else saved[id] = value;
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* ignore */
  }
}

export class Setting<T extends boolean | number | string> {
  private current: T;
  private watchers = new Set<(v: T) => void>();

  constructor(readonly def: Common<T>, readonly control: Control, private valid: (v: unknown) => v is T) {
    const old = savedValue(def.id);
    this.current = valid(old) ? old : def.default;
  }

  get value(): T {
    return this.current;
  }

  set(v: T): void {
    if (v === this.current || !this.valid(v)) return;
    this.current = v;
    saveValue(this.def.id, v === this.def.default ? undefined : v);
    for (const f of this.watchers) f(v);
  }

  /** A value from somewhere else, such as a saved copy of the profile. A wrong one changes nothing. */
  take(v: unknown): void {
    if (this.valid(v)) this.set(v);
  }

  reset(): void {
    this.set(this.def.default);
  }

  /** Calls `f` now and after every change. Returns a function that stops it. */
  watch(f: (v: T) => void): () => void {
    this.watchers.add(f);
    f(this.current);
    return () => this.watchers.delete(f);
  }
}

export type AnySetting = Setting<boolean> | Setting<number> | Setting<string>;

/** Everything the player changed, to save it somewhere else. `fillSettings` takes it. */
export const settingsData = (): Record<string, unknown> => ({ ...saved });

/** Takes settings from such data, except for those that were changed in this browser and those in `not`. */
export function fillSettings(data: Record<string, unknown>, not: readonly string[]): void {
  for (const s of ALL) if (saved[s.def.id] === undefined && !not.includes(s.def.id)) s.take(data[s.def.id]);
}

/** Every setting, in the order the screen shows them. */
export const ALL: AnySetting[] = [];

export function toggle(def: ToggleDef): Setting<boolean> {
  const s = new Setting<boolean>(def, { kind: 'toggle' }, (v): v is boolean => typeof v === 'boolean');
  ALL.push(s);
  return s;
}

export function slider(def: SliderDef): Setting<number> {
  const { min, max, step, format = (v: number) => `${Math.round(v * 100)}%` } = def;
  const s = new Setting<number>(def, { kind: 'slider', min, max, step, format }, (v): v is number => typeof v === 'number' && v >= min && v <= max);
  ALL.push(s);
  return s;
}

export function choice<T extends string>(def: ChoiceDef<T>): Setting<T> {
  const s = new Setting<T>(def, { kind: 'choice', options: def.options }, (v): v is T => def.options.some((o) => o.value === v));
  ALL.push(s as unknown as Setting<string>);
  return s;
}
