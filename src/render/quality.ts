import { Governor } from '../perf/governor';
import { graphicsQuality } from '../settings/list';
import { savedValue, saveValue } from '../settings/store';
import { QUALITY } from './three/style';

export type QualityLevel = (typeof QUALITY)[number];

const LOWEST = QUALITY.length - 1;
const NAMED = { high: 0, medium: 2, low: LOWEST } as const;
/** The levels as the player reads them. */
const CALLED = ['High', 'a bit below High', 'Medium', 'a bit below Medium', 'Low'];
/** After this many days, automatic tries one step better, because a slow visit may have had other reasons. */
const RETRY_DAYS = 7;
const SAVED = 'graphicsAuto';

/** What automatic found out on earlier visits. */
interface Found {
  level: number;
  /** Lower levels did not make it faster. */
  futile: boolean;
  /** Day number. */
  day: number;
}

const today = () => Math.floor(Date.now() / 86_400_000);

function isLevel(v: unknown): v is keyof typeof NAMED {
  return typeof v === 'string' && Object.hasOwn(NAMED, v);
}

function found(): Found | null {
  const f = savedValue(SAVED) as Partial<Found> | undefined;
  if (!f || typeof f !== 'object' || !Number.isInteger(f.level) || typeof f.day !== 'number') return null;
  return { level: Math.max(0, Math.min(LOWEST, f.level!)), futile: f.futile === true, day: f.day };
}

/**
 * How much the graphics card is asked to do. The player picks High, Medium or Low in the settings, or leaves it on
 * Automatic, which starts at High and steps down only while a match runs slowly. What each level changes is in `QUALITY`.
 */
class Quality {
  /** The level for this page only, from ?quality= or the performance test. */
  private forced: number | null = null;
  private governor: Governor;

  constructor() {
    const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('quality');
    if (isLevel(asked)) this.forced = NAMED[asked];
    const f = found();
    const old = f !== null && today() - f.day >= RETRY_DAYS;
    this.governor = new Governor(f ? Math.max(0, f.level - (old ? 1 : 0)) : 0, LOWEST);
    this.governor.futile = f !== null && f.futile && !old;
  }

  /** Position in `QUALITY`. 0 is the full picture. */
  get level(): number {
    if (this.forced !== null) return this.forced;
    const c = graphicsQuality.value;
    return c === 'auto' ? this.governor.level : NAMED[c];
  }

  get look(): QualityLevel {
    return QUALITY[this.level];
  }

  /** For reports, such as "high" or "medium, automatic". */
  get text(): string {
    const auto = this.forced === null && graphicsQuality.value === 'auto';
    return `${this.look.name}${auto ? ', automatic' : ''}`;
  }

  /** Where automatic has stepped down to, in words, or null while it shows the full picture. Nobody is told during a match: it stands in the settings. */
  get lowered(): string | null {
    return graphicsQuality.value === 'auto' && this.governor.level ? CALLED[this.governor.level] : null;
  }

  /** Keeps one level during the performance test, so that results compare. Returns a function that lets go. */
  hold(): () => void {
    const before = this.forced;
    if (before === null) this.forced = graphicsQuality.value === 'auto' ? NAMED.high : NAMED[graphicsQuality.value];
    return () => (this.forced = before);
  }

  matchStarted(): void {
    this.governor.begin();
  }

  /** Every frame of a running match, with the milliseconds since the last one. */
  frame(gap: number): void {
    if (this.forced !== null || graphicsQuality.value !== 'auto') return;
    const { level, futile } = this.governor;
    this.governor.add(gap);
    if (this.governor.level === level && this.governor.futile === futile) return;
    saveValue(SAVED, { level: this.governor.level, futile: this.governor.futile, day: today() } satisfies Found);
  }
}

export const quality = new Quality();
