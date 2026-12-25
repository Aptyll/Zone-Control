import { placeOf } from '../profile/record';
import type { World } from '../sim/world';

export interface Standing {
  /** 1 is the winner. Null while the team still fights. */
  place: number | null;
  /** Its players, the one at this computer first. */
  players: number[];
}

/** The teams in the order they finished. Those that still fight stand on top. */
export function standings(w: World, me: number): Standing[] {
  const teams = [...new Set(w.players.map((p) => p.team))].map((team): Standing => {
    const own = w.players.filter((p) => p.team === team);
    return {
      place: w.winner < 0 && own.some((p) => p.alive) ? null : placeOf(w, own[0].id),
      players: own.map((p) => p.id).sort((a, b) => Number(b === me) - Number(a === me)),
    };
  });
  return teams.sort((a, b) => (a.place ?? 0) - (b.place ?? 0));
}
