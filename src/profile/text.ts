import type { Difficulty, Mode } from '../config';
import { cleanName } from '../net/protocol';
import { FIRST_SEAT, playerLook } from '../render/palette';
import type { MatchDetails, MatchMoment, MatchRecord, Result } from './record';

/** How matches are put into words, in one place for the history, the match details and the end screen. */

export const MODE_NAMES: Record<Mode, string> = { teams: 'Teams', ffa: 'Free for all' };
export const LEVEL_NAMES: Record<Difficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
export const RESULT_NAMES: Record<Result, string> = { won: 'Victory', lost: 'Defeat', left: 'Left early' };

export const number = (n: number): string => Math.round(n).toLocaleString('en-US');
export const count = (n: number, one: string, many = `${one}s`): string => `${number(n)} ${n === 1 ? one : many}`;

export function ordinal(n: number): string {
  const teen = Math.floor((n % 100) / 10) === 1;
  return `${n}${(!teen && ['', 'st', 'nd', 'rd'][n % 10]) || 'th'}`;
}

/** What it was played against: the level of the computers, or people. */
export const rivals = (m: MatchRecord): string => (m.kind === 'quick' ? 'Quick match' : m.kind === 'friends' ? 'With friends' : LEVEL_NAMES[m.difficulty]);

/** Hours and minutes, for time that adds up over many matches. */
export function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60);
  return h ? `${number(h)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}` : `${minutes} min`;
}

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);

/** Today, Yesterday, or the date. The year only when it is another one. */
export function dayName(at: number, weekday = false, now = Date.now()): string {
  const days = Math.round((midnight(now) - midnight(at)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(weekday ? { weekday: 'long' } : {}), ...(sameYear ? {} : { year: 'numeric' }) });
}

/** In the way the player's own system writes the time of day. */
export const timeOfDay = (at: number): string => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export const colorsOf = (m: MatchRecord): string[] => playerLook(m.mode).colors;

/** "You", a person's name, or the color of a computer player. */
export function playerNames(m: MatchRecord, d: MatchDetails): string[] {
  const { names } = playerLook(m.mode);
  return d.players.map((p, i) => (i === d.me ? 'You' : p.name !== null ? cleanName(p.name) || `Player ${i + 1}` : i === 0 ? FIRST_SEAT : names[i]));
}

export const listed = (names: string[]): string => names.join(' and ');

/**
 * One line of what happened, from the player's side. The loss of a last bunker is left out: the line about the player
 * going out tells it. `null` for a moment without a line of its own.
 */
export function momentText(d: Pick<MatchDetails, 'me' | 'moments'>, moment: MatchMoment, names: string[]): string | null {
  const who = names[moment.player];
  const me = moment.player === d.me;
  const whose = me ? 'your' : `${who}'s`;
  if (moment.t === 'nuke') return moment.kills ? `${who} nuked ${count(moment.kills, 'soldier')}` : `${me ? 'Your' : whose} nuke hit nobody`;
  const by = moment.by >= 0 ? names[moment.by] : null;
  if (moment.t === 'out') return by ? `${by} knocked ${me ? 'you' : who} out` : `${who} ${me ? 'were' : 'was'} knocked out`;
  if (d.moments.some((o) => o.t === 'out' && o.player === moment.player && Math.abs(o.at - moment.at) < 0.2)) return null;
  return by ? `${by} destroyed ${whose} bunker` : `${who} lost a bunker`;
}
