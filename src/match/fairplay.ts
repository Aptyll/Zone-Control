/** What happens when someone disconnects, stops playing or leaves, and what it means for their next match. */
import { FAIR_PLAY } from '../config';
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
