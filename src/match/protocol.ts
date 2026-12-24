import type { ChatTarget } from './chat';

/** Messages between a browser and the quick match queue (server/queue.ts). The match itself speaks src/net/protocol.ts. */

export type QueueRequest =
  /** Always first. `card`: what the server gave this browser last time (card.ts). Answered with `card`. */
  /** `v`: the version of the game, because only equal ones can play together. */
  | { t: 'hello'; v: string; card?: string }
  /** Get in line, or change the name while waiting. `left`: a running match this person walked out of and does not want back. */
  | { t: 'queue'; name: string; left?: string }
  /** Do not wait for more people. */
  | { t: 'now' }
  | { t: 'cancel' }
  /** About somebody in a match this player was in. `seat` is their player number. */
  | { t: 'avoid'; code: string; seat: number; on: boolean }
  | { t: 'report'; code: string; seat: number };

export type QueueReply =
  /** Keep this and bring it next time. */
  | { t: 'card'; card: string }
  /** `left`: seconds until the match starts at the latest. `playing`: people in quick matches right now. */
  | { t: 'waiting'; left: number; waiting: number; playing: number }
  /** Join this room with this token, the same way an invite link works. */
  | { t: 'match'; code: string; token: string }
  /** `taken`: the same person is in the queue in another tab. */
  | { t: 'error'; why: 'full' | 'taken' };

export type { ChatTarget };
