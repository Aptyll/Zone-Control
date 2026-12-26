import { ST, STRUCT_STATS } from './config';
import { Structure } from './sim/entities';
import type { World } from './sim/world';

/** How a bunker looked when the match began. */
function asNew({ id, owner, type, x, y, half, look, ring }: Structure): Structure {
  return Object.assign(new Structure(id, owner, type, x, y, half, STRUCT_STATS[type].hp, true), { look, ring });
}

/**
 * The enemies' buildings as the player knows them. One that is out of sight stays on the map the way it looked when they
 * last saw it, as in StarCraft II, until they see its place again. So the fog hides what happens there: nothing burns, gets
 * finished or falls before their eyes. Where everybody starts is no secret, because a match opens with the whole arena, so
 * the first bunkers are known from the start (Noah, 2026-12-26).
 *
 * It is there for the pictures and for the mouse. The simulation has a list of its own (`Fog.known`), and computer players go by that.
 */
export class Memory {
  private readonly kept = new Map<number, Structure>();
  private version = -1;

  /** `opened`: the match began with a look at the whole arena. */
  constructor(readonly world: World, readonly viewer: number, opened: boolean) {
    if (!opened) return;
    for (const s of world.structures.slice(0, world.players.length)) {
      // somebody who has been there since then knows better
      const been = world.fog.known[viewer].has(s.id) || world.fog.isExplored(viewer, s.x, s.y);
      if (!been && !world.allied(s.owner, viewer)) this.kept.set(s.id, asNew(s));
    }
  }

  /** How this building looked when the player last saw it, or undefined when they do not know of it. */
  of(id: number): Structure | undefined {
    this.look();
    return this.kept.get(id);
  }

  /** One fell in sight of the player, or their side got the reward for it. */
  fell(x: number, y: number): void {
    for (const s of this.kept.values()) if (s.x === x && s.y === y) this.kept.delete(s.id);
  }

  /** Looks around, once after each change of what the player sees. */
  private look(): void {
    const { world: w, viewer, kept } = this;
    if (w.fog.version === this.version) return;
    this.version = w.fog.version;
    for (const s of w.structures) {
      const then = kept.get(s.id);
      if (w.allied(s.owner, viewer) || !(s.alive || then)) continue;
      const seen = w.structVisibilityFor(viewer, s);
      if (!s.alive) {
        if (seen === 1 || this.isOver(s)) kept.delete(s.id);
      } else if (seen === 1 || (seen && !then)) kept.set(s.id, Object.assign(then ?? asNew(s), s));
    }
  }

  /** It is gone and everybody can know that: its owner is out, a turret burnt out after its time, or a Howitzer drove away from where it was built. */
  private isOver(s: Structure): boolean {
    return !this.world.players[s.owner].alive || s.type === ST.GunSite || (s.expiresTick >= 0 && this.world.tick >= s.expiresTick);
  }
}
