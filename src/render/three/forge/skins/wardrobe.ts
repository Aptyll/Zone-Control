import { MAX_PLAYERS, UNIT_STATS, UT, type UnitType } from '../../../../config';
import type { SkinUnit } from '../../../../collection/catalog';
import { rowOf } from './finishes';

export const UNIT_OF: Record<SkinUnit, UnitType> = {
  trooper: UT.Trooper, raider: UT.Raider, brute: UT.Brute, sniper: UT.Sniper, howitzer: UT.Howitzer, builder: UT.Builder,
};

const TYPES = UNIT_STATS.length;

/** Which skin each player's units wear, as rows of the finish table. Only for drawing: the simulation knows nothing of skins. */
export class Wardrobe {
  private rows = new Uint8Array(MAX_PLAYERS * TYPES);

  row(owner: number, type: number): number {
    return this.rows[owner * TYPES + type];
  }

  /** `finishes` holds the name of a finish per unit; units that are not in it wear the standard look. */
  dress(owner: number, finishes: Partial<Record<SkinUnit, string>>): void {
    for (const unit of Object.keys(UNIT_OF) as SkinUnit[]) this.rows[owner * TYPES + UNIT_OF[unit]] = rowOf(finishes[unit]);
  }

  clear(): void {
    this.rows.fill(0);
  }
}
