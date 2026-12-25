import { U, UPGRADE_EFFECTS as E, UPGRADES } from '../config';
import type { IconName } from './icons';

/** One upgrade that has many levels: what gets better, and by how much with every level, the way the console writes it. */
interface Line {
  id: string;
  label: string;
  icon: IconName;
  step: number;
  digits: number;
}

/** The name on its button. The heading above the list says already whose it is. */
const word = (id: string): string => UPGRADES.find((d) => d.id === id)!.name.replace('Base ', '').toLowerCase();
const line = (id: string, icon: IconName, step: number, digits = 0): Line => ({ id, label: word(id), icon, step, digits });

/** What the levels of the upgrades add up to, in the order of their buttons. */
export const SUMS = {
  soldiers: [
    line('armor', 'armor', E.armor),
    line('weapons', 'weapons', E.weapons),
    line('range', 'range', E.range / U, 1),
    line('regen', 'regen', E.regen, 1),
    line('speed', 'speed', E.speed / U, 1),
  ],
  base: [
    line('structArmor', 'armor', E.structArmor),
    line('structRegen', 'regen', E.structRegen),
    line('capacity', 'capacity', E.capacity),
  ],
} satisfies Record<string, Line[]>;

/** What `level` levels add, such as "+9". */
export const sumOf = ({ step, digits }: Line, level: number): string => (level ? `+${+(step * level).toFixed(digits)}` : '0');

/** Whether there is another level to buy after this one. */
export const hasNext = (id: string, level: number): boolean => level < UPGRADES.find((d) => d.id === id)!.maxLevel;
