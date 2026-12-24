/** What happens when someone disconnects, stops playing or leaves, and what it means for their next match. */
import { FAIR_PLAY, QUICK_MESSAGES } from '../config';
import { rate, type Rating } from './rating';

export interface Presence {
  /** When the connection was lost, or null while connected. Seconds. */
  goneSince: number | null;
  /** Pressed Leave, rather than dropping out by accident. */
  quit: boolean;
  /** Last input of any kind, the camera included. */
  lastInput: number;
}

/** Who plays a seat right now. A player who comes back always gets the seat back. */
export function seatControl(p: Presence, now: number): 'person' | 'ask-still-there' | 'computer' {
  if (p.goneSince !== null) return p.quit || now - p.goneSince >= FAIR_PLAY.dropGrace ? 'computer' : 'person';
  const idle = now - p.lastInput;
  return idle >= FAIR_PLAY.idleOut ? 'computer' : idle >= FAIR_PLAY.idleWarn ? 'ask-still-there' : 'person';
}

/**
 * Did this player walk out on other people? `awaySince`: when the computer took the seat for the last time,
 * null if the player was there at the end. `endedAt`: when their own bunkers were gone or the match ended;
 * going after that is fine. `othersPlaying`: whether any other person was still in the match.
 */
export function walkedOut(awaySince: number | null, endedAt: number, othersPlaying: boolean): boolean {
  return othersPlaying && awaySince !== null && endedAt - awaySince > FAIR_PLAY.awayLimit;
}

/** Points forgive themselves: one bad evening is gone after a few finished matches. */
export function nextLeavePoints(points: number, left: boolean): number {
  return left ? Math.min(FAIR_PLAY.maxPoints, points + FAIR_PLAY.leavePoints) : Math.max(0, points - FAIR_PLAY.finishPoints);
}

export interface TeamResult {
  members: Array<{ rating: Rating; left: boolean }>;
  place: number;
}

/**
 * Ratings after a match, with leaving taken into account: whoever left is rated as if their team came last and
 * gains nothing if the computer won it for them; whoever was left behind cannot lose rating.
 */
export function rateMatch(teams: TeamResult[]): Rating[][] {
  const ratings = teams.map((t) => t.members.map((m) => m.rating));
  const places = teams.map((t) => t.place);
  const normal = rate(ratings, places);
  return teams.map((team, i) => {
    const someoneLeft = team.members.some((m) => m.left);
    if (!someoneLeft) return normal[i];
    const last = rate(ratings, places.map((p, j) => (j === i ? teams.length + 1 : p)))[i];
    return team.members.map((m, k) => {
      if (m.left) return { mu: Math.min(m.rating.mu, last[k].mu), sigma: last[k].sigma };
      return normal[i][k].mu < m.rating.mu ? m.rating : normal[i][k];
    });
  });
}

/**
 * The server never sees the match itself, so every person's browser reports the finishing order and more than
 * half must agree. Returns null when they do not; the match then changes nobody's rating.
 */
export function agreedPlaces(reports: number[][]): number[] | null {
  const votes = new Map<string, number>();
  for (const r of reports) votes.set(r.join(), (votes.get(r.join()) ?? 0) + 1);
  for (const [key, n] of votes) if (n * 2 > reports.length) return key.split(',').map(Number);
  return null;
}

/** Quick messages allowed right now; keep one per player. */
export class MessageLimit {
  private tokens = QUICK_MESSAGES.burst;
  private at = -Infinity;

  /** True if the message may go out. */
  send(now: number): boolean {
    this.tokens = Math.min(QUICK_MESSAGES.burst, this.tokens + (now - this.at) / QUICK_MESSAGES.refill);
    this.at = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/** Messages a player may send to the whole table at this moment. */
export function openMessages(matchTime: number, outOrOver: boolean): string[] {
  const [luck, gg] = QUICK_MESSAGES.everyone;
  return outOrOver ? [gg] : matchTime <= QUICK_MESSAGES.startWindow ? [luck] : [];
}
