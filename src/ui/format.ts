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

/** What a message is about, and what else it says: up to the first colon, or up to the first full stop after more than one word, because a name can have one. */
export function headline(text: string): [main: string, rest: string] {
  const words = text.split(' ');
  const end = words.findIndex((word, i) => word.endsWith(':') || (i > 0 && word.endsWith('.'))) + 1 || words.length;
  return [words.slice(0, end).join(' '), words.slice(end).join(' ')];
}

/** For names that end up inside HTML. */
export const escapeHtml = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
