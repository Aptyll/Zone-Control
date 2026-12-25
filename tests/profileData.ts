import { vi } from 'vitest';
import type { MatchDetails, MatchPlayer, MatchRecord } from '../src/profile/record';

/** What the tests of the profile share: a browser with storage, and matches to put into it. */

/** One browser with room for `room` characters. `visit` opens the game in it, and calling that again is the next visit. */
export function browser(room = Infinity, data: Record<string, string> = {}) {
  const size = () => Object.entries(data).reduce((n, [k, v]) => n + k.length + v.length, 0);
  const visit = async () => {
    vi.resetModules();
    vi.stubGlobal('window', { addEventListener: () => {} });
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data[k] ?? null,
      removeItem: (k: string) => void delete data[k],
      setItem: (k: string, v: string) => {
        if (size() - (data[k]?.length ?? 0) + v.length > room) throw new Error('QuotaExceededError');
        data[k] = v;
      },
    });
    const list = await import('../src/settings/list');
    return {
      list, ...(await import('../src/profile/copy')), ...(await import('../src/profile/matches')), ...(await import('../src/profile/profile')), ...(await import('../src/profile/reached')),
      ...(await import('../src/collection/store')), keys: await import('../src/settings/keys'),
    };
  };
  return { data, visit };
}
export type Game = Awaited<ReturnType<ReturnType<typeof browser>['visit']>>;

export const record = (id: string, at: number, over: Partial<MatchRecord> = {}): MatchRecord => ({
  id, at, kind: 'solo', mode: 'teams', difficulty: 'easy', result: 'won', place: 1, teams: 4, clock: 1680, seconds: 1200,
  stats: { kills: 9, losses: 4, minerals: 900, crystals: 0, bunkersBuilt: 2, bunkersLost: 1, destroyed: 3, nukes: 1, score: 800, army: 60 },
  made: [40, 0, 9, 0, 0, 1], killed: [5, 0, 4, 0, 0, 0], shape: [0, 30, 60], ...over,
});
export const player = (team: number): MatchPlayer => ({
  name: team ? null : 'Kim', ai: team > 0, team, outAt: team ? 90 : null, stats: record('', 0).stats, made: [1, 0, 0, 0, 0, 0], killed: [0, 0, 0, 0, 0, 0], upgrades: { weapons: 3 }, buildings: [1, 0, 0, 0, 0, 0],
});
export const details = (id: string, over: Partial<MatchDetails> = {}): MatchDetails => ({
  id, me: 0, clock: 1680, winner: 0, players: [player(0), player(1)],
  log: { at: [0, 840, 1680], soldiers: [[1, 2, 3], [4, 0, 0]], bunkers: [[1, 1, 1], [1, 0, 0]], kills: [[0, 1, 2], [0, 0, 0]] },
  moments: [{ t: 'nuke', at: 80, player: 0, kills: 12 }, { t: 'out', at: 90, player: 1, by: 0 }], ...over,
});
