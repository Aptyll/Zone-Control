import { MAX_PLAYERS, UNIT_STATS, UT, type UnitType } from '../../../../config';
import type { SkinUnit, Skins } from '../../../../collection/catalog';
import { loadPatterns } from './dress';
import { finishOf } from './finishes';
import { skinNumber } from './specials';

export const UNIT_OF: Record<SkinUnit, UnitType> = {
  trooper: UT.Trooper, raider: UT.Raider, brute: UT.Brute, sniper: UT.Sniper, howitzer: UT.Howitzer, builder: UT.Builder,
};

const TYPES = UNIT_STATS.length;

/** Which skin each player's units wear, by its number (see specials.ts). Only for drawing: the simulation knows nothing of skins. */
export class Wardrobe {
  private worn = new Uint8Array(MAX_PLAYERS * TYPES);

  skin(owner: number, type: number): number {
    return this.worn[owner * TYPES + type];
  }

  /** Units that are not in `skins` wear the standard look. */
  dress(owner: number, skins: Skins): void {
    for (const unit of Object.keys(UNIT_OF) as SkinUnit[]) this.worn[owner * TYPES + UNIT_OF[unit]] = skinNumber(unit, skins[unit]);
    if (Object.values(skins).some((name) => finishOf(name)?.onPaint || finishOf(name)?.onPlate)) loadPatterns().catch((err) => console.warn('skin patterns could not load:', err));
  }
}
