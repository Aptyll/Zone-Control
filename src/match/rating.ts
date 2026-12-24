/**
 * Hidden skill estimate. Each player has a best guess (mu) and how unsure we are of it (sigma).
 * Method: the Plackett-Luce update from Weng and Lin, "A Bayesian Approximation Method for Online Ranking"
 * (JMLR 2011), which handles several teams finishing in order. Pure functions, no dependencies.
 */
import { RATING, type Difficulty } from '../config';

export interface Rating {
  mu: number;
  sigma: number;
}

export const startRating = (): Rating => ({ ...RATING.start });

/** Computer seats have a fixed rating: they are the yardstick everyone is measured against. */
export const aiRating = (level: Difficulty): Rating => ({ mu: RATING.ai[level], sigma: RATING.aiSigma });

/** The computer level closest to a rating. */
export function nearestLevel(mu: number): Difficulty {
  return (Object.keys(RATING.ai) as Difficulty[]).reduce((a, b) => (Math.abs(RATING.ai[b] - mu) < Math.abs(RATING.ai[a] - mu) ? b : a));
}

function strengths(teams: Rating[][]) {
  const mu = teams.map((t) => t.reduce((a, p) => a + p.mu, 0));
  const variance = teams.map((t) => t.reduce((a, p) => a + p.sigma ** 2, 0));
  // every team counts beta once per member, so a team of two is not judged by the luck of one
  const c = Math.sqrt(teams.reduce((a, t, i) => a + variance[i] + t.length * RATING.beta ** 2, 0));
  const top = Math.max(...mu);
  return { variance, c, power: mu.map((m) => Math.exp((m - top) / c)) };
}

/** Each team's chance to win the match. */
export function winChances(teams: Rating[][]): number[] {
  const { power } = strengths(teams);
  const sum = power.reduce((a, b) => a + b, 0);
  return power.map((p) => p / sum);
}

/** New ratings after a match. places: 1 for the winners, equal numbers for a tie. */
export function rate(teams: Rating[][], places: number[]): Rating[][] {
  const { variance, c, power } = strengths(teams);
  // for every place: the summed power of the teams still in the running, and how many share the place
  const running = places.map((r) => power.reduce((a, p, i) => a + (places[i] >= r ? p : 0), 0));
  const tied = places.map((r) => places.filter((q) => q === r).length);
  return teams.map((team, i) => {
    let better = 0; // finished better (+) or worse (-) than expected
    let learned = 0;
    for (let q = 0; q < teams.length; q++) {
      if (places[q] > places[i]) continue;
      const p = power[i] / running[q];
      better += ((q === i ? 1 : 0) - p) / tied[q];
      learned += (p * (1 - p)) / tied[q];
    }
    const spread = Math.sqrt(variance[i]) / c;
    return team.map((old) => {
      const v = old.sigma ** 2;
      const shrink = Math.max(1 - (v / c ** 2) * spread * learned, RATING.minShrink);
      return {
        mu: old.mu + (v / c) * better,
        // a little doubt comes back every match, so a player who improves is not stuck
        sigma: Math.min(RATING.start.sigma, Math.sqrt(v * shrink + RATING.drift ** 2)),
      };
    });
  });
}

/** Places for the teams from when each one fell. null: still standing at the end. */
export function placesFrom(fellAt: Array<number | null>): number[] {
  const t = fellAt.map((f) => f ?? Infinity);
  return t.map((mine) => 1 + t.filter((other) => other > mine).length);
}
