import { STRUCT_STATS, type StructType } from '../config';

export function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * A number as the player reads it, everywhere in the game: "1000 minerals", and a comma only where a number is too long to
 * read without one, "14,335". `largest` is for numbers under each other: when the largest of them has a comma, all of them have.
 */
export const number = (n: number, largest = n): string =>
  Math.max(Math.abs(n), Math.abs(largest)) < 9999.5 ? String(Math.round(n)) : Math.round(n).toLocaleString('en-US');

/** The name of a building where there is little room, and on its key: "Cache", "Turret". */
export const shortName = (type: StructType): string => STRUCT_STATS[type].name.replace(/^(Supply|Sentry) | Tower$/g, '');

/** What a message is about, and what else it says: up to the first colon, or up to the end of the first sentence. A name can have a full stop too, and then the sentence goes on. */
export function headline(text: string): [main: string, rest: string] {
  const words = text.split(' ');
  const goesOn = (i: number): boolean => i === 0 || /^[a-z]/.test(words[i + 1] ?? '');
  const end = words.findIndex((word, i) => word.endsWith(':') || (word.endsWith('.') && !goesOn(i))) + 1 || words.length;
  return [words.slice(0, end).join(' '), words.slice(end).join(' ')];
}

/**
 * A name in one line, or in two where it is longer than that, as even as its words allow. (A text that the browser wraps
 * keeps the width it was offered, so what stands beside it is further away than from a short one.)
 */
export function inTwo(name: string, longest = 12): string[] {
  const words = name.split(' ');
  if (name.length <= longest || words.length < 2) return [name];
  const cuts = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
  const width = (lines: string[]) => Math.max(...lines.map((l) => l.length));
  return cuts.reduce((best, cut) => (width(cut) < width(best) ? cut : best));
}

/** For names that end up inside HTML. */
export const escapeHtml = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
