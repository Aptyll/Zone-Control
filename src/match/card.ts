/**
 * The player card: skill and leave points, kept in the player's own browser instead of on our server.
 * The server signs it, so editing it by hand makes it invalid. It holds a random id and no personal details.
 *
 * Known limits, fine for a small game: clearing the browser starts over as a new player, another device is
 * another card, and an old card can be put back (it is at most `maxAge` old).
 */
import type { Rating } from './rating';

export interface PlayerCard {
  id: string;
  rating: Rating;
  games: number;
  leavePoints: number;
  /** Ids of people this player does not want as a partner again. */
  avoid: string[];
  /** Matches in which somebody reported this player, since chat was last taken away. */
  reports: number;
  /** Finished matches left without chat. */
  quiet: number;
  issued: number; // seconds since 1970
}

const bytes = (s: string) => new TextEncoder().encode(s);
const toText = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromText = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const keyFor = (secret: string) =>
  crypto.subtle.importKey('raw', bytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

export async function signCard(card: PlayerCard, secret: string): Promise<string> {
  const body = toText(bytes(JSON.stringify(card)));
  const sig = await crypto.subtle.sign('HMAC', await keyFor(secret), bytes(body));
  return `${body}.${toText(new Uint8Array(sig))}`;
}

/** The card, or null if it was changed, is damaged, or is older than maxAge seconds. */
export async function readCard(text: string, secret: string, now: number, maxAge: number): Promise<PlayerCard | null> {
  try {
    const [body, sig] = text.split('.');
    if (!(await crypto.subtle.verify('HMAC', await keyFor(secret), fromText(sig), bytes(body)))) return null;
    const card = JSON.parse(new TextDecoder().decode(fromText(body))) as PlayerCard;
    return now - card.issued <= maxAge ? card : null;
  } catch {
    return null; // not a card at all
  }
}
