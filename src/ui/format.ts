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

/** What a message is about, and what else it says: up to the first colon, or up to the end of the first sentence. */
export function headline(text: string): [main: string, rest: string] {
  const end = text.search(/[.:!] /) + 1 || text.length;
  return [text.slice(0, end), text.slice(end + 1)];
}

/** How many letters somebody has to read, for how long it stays. A key is one, and tags are none. */
export const lettersIn = (text: string): number => text.replace(/<[^>]+>/g, '').replace(/\{[^}]+\}/g, 'K').length;

/** A player in a message. It is a mark and not the name itself, so that `withNames` can color it, and a name may have any letters in it. */
export const named = (id: number): string => `@${id}`;

/** Puts the players' names into a text for the page, each in the color of its player. */
export const withNames = (html: string, name: (id: number) => string, color: readonly string[]): string =>
  html.replace(/@(\d)/g, (_mark, id: string) => `<i style="color: ${color[+id]}">${escapeHtml(name(+id))}</i>`);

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
