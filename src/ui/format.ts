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

/** For names that end up inside HTML. */
export const escapeHtml = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
