import { U, UPGRADE_EFFECTS as E, UPGRADES } from '../config';

/** One upgrade that has many levels: what gets better, and by how much with every level, the way the console writes it. */
interface Line {
  id: string;
  label: string;
  step: number;
  digits: number;
}

/** The name on its button. The heading above the list says already whose it is. */
const word = (id: string): string => UPGRADES.find((d) => d.id === id)!.name.replace('Base ', '').toLowerCase();
const line = (id: string, step: number, digits = 0): Line => ({ id, label: word(id), step, digits });

/** What the levels of the upgrades add up to, in the order of their buttons. With as many digits as it takes for every level to show. */
export const SUMS = {
  soldiers: [
    line('armor', E.armor),
    line('weapons', E.weapons),
    line('range', E.range / U, 2),
    line('regen', E.regen, 1),
    line('speed', E.speed / U, 1),
  ],
  base: [
    line('structArmor', E.structArmor),
    line('structRegen', E.structRegen),
    line('capacity', E.capacity),
  ],
} satisfies Record<string, Line[]>;

/** What `level` levels add, such as "+9". */
export const sumOf = ({ step, digits }: Line, level: number): string => (level ? `+${+(step * level).toFixed(digits)}` : '0');

/** Whether there is another level to buy after this one. */
export const hasNext = (id: string, level: number): boolean => level < UPGRADES.find((d) => d.id === id)!.maxLevel;
