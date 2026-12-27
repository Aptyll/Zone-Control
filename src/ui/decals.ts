import { UT, type UnitType } from '../config';
import { type Decal, unitPicture } from './portraits';

/** What is painted on the armor of a soldier by hand. The pictures are rendered without it, and all numbers here are pixels of a picture 320 high. */
const HIGH = 320;

type Way = readonly [x: number, y: number];
/** A place that lies flat on the armor: its middle, and where one goes from there along a line and down from it. */
interface Plate { at: Way; along: Way; down: Way }

/** From a plate to a picture: its middle is 0, and `along` and `down` are 1 away from there. */
const onto = ({ at, along, down }: Plate, high: number): DOMMatrix => new DOMMatrix([...along, ...down, ...at].map((v) => (v * high) / HIGH));

/** The number on a helmet, with half of it to each side. Armor of its own has none (the skins in specials.ts), or somewhere else. */
const NUMBER: Partial<Record<UnitType, Plate>> = {
  [UT.Trooper]: { at: [166.5, 89], along: [14.5, -2.9], down: [-2.4, 12.5] },
};

/** For a soldier who is shown in a mirror: the number is turned round, so that it can still be read. */
export function readable(type: UnitType, special: boolean): Decal | null {
  const plate = NUMBER[type];
  if (!plate || special) return null;
  return {
    id: `readable ${unitPicture(type)}`,
    paint: (g) => {
      const to = onto(plate, g.canvas.height);
      g.save();
      g.setTransform(to);
      g.beginPath();
      g.rect(-1, -1, 2, 2);
      g.clip();
      g.setTransform(to.multiply(new DOMMatrix([-1, 0, 0, 1, 0, 0])).multiply(to.inverse()));
      g.drawImage(g.canvas, 0, 0);
      g.restore();
    },
  };
}

/** Where a kind of soldier keeps count on the helmet: the middle, one pixel along a line, and one down. */
const COUNT: Partial<Record<UnitType, Plate>> = {
  [UT.Trooper]: { at: [230, 84], along: [1, 0.02], down: [-0.03, 1] },
  [UT.Raider]: { at: [186, 41], along: [0.82, 0.24], down: [-0.12, 0.82] },
  [UT.Brute]: { at: [213, 50], along: [1, 0.03], down: [-0.04, 1] },
  [UT.Sniper]: { at: [212, 74], along: [1, 0], down: [0, 1] },
};
/** How many groups of five there is room for, side by side and below each other, and how large they are then. A few are large: nobody would look for one small stroke. */
const ROOM = [{ groups: 1, lines: 1, size: 2 }, { groups: 2, lines: 1, size: 1.6 }, { groups: 2, lines: 2, size: 1.4 }] as const;
const MOST = ROOM[ROOM.length - 1];
/** A stroke: how high and wide it is, from one to the next, from one group to the next, and from one line to the next. */
const STROKE = { high: 10, wide: 2.3, next: 4, group: 20.5, line: 13, white: 'rgba(228, 232, 234, 0.9)', dark: 'rgba(18, 21, 26, 0.85)', light: 195 };

/** One stroke for each enemy building that the player destroyed, in groups of five, like the people in tanks and planes who paint their hits on them. */
export function hits(type: UnitType, count: number, special: boolean): Decal | null {
  const plate = COUNT[type];
  if (!plate || special || !count) return null;
  const n = Math.min(count, MOST.groups * MOST.lines * 5);
  const { groups, lines, size } = ROOM.find((r) => n <= r.groups * r.lines * 5)!;
  return {
    id: `hits ${n}`,
    paint: (g) => {
      // as if painted by hand, but always the same
      const uneven = (i: number, by: number) => (((i * 7919 + 13) % 17) / 8 - 1) * by;
      g.save();
      const to = onto(plate, g.canvas.height).scale(size);
      g.lineWidth = STROKE.wide;
      for (let i = 0; i < n; i++) {
        const [group, k] = [Math.floor(i / 5), i % 5];
        const x = (group % groups - (groups - 1) / 2) * STROKE.group - 1.5 * STROKE.next;
        const y = (Math.floor(group / groups) - (lines - 1) / 2) * STROKE.line;
        if (!k) { // white paint cannot be seen on white armor
          const p = to.transformPoint(new DOMPoint(x + 1.5 * STROKE.next, y));
          const s = (6 * size * g.canvas.height) / HIGH;
          const { data } = g.getImageData(p.x - s, p.y - s, 2 * s, 2 * s);
          let sum = 0;
          for (let j = 0; j < data.length; j += 4) sum += 0.3 * data[j] + 0.59 * data[j + 1] + 0.11 * data[j + 2];
          g.strokeStyle = (4 * sum) / data.length > STROKE.light ? STROKE.dark : STROKE.white;
        }
        g.setTransform(to);
        g.beginPath();
        const h = STROKE.high / 2 + uneven(i, 0.6);
        if (k < 4) {
          const at = x + k * STROKE.next + uneven(i + 3, 0.35);
          g.moveTo(at + 0.8 + uneven(i + 5, 0.5), y - h);
          g.lineTo(at - 0.8, y + h);
        } else { // the fifth goes across the other four
          g.moveTo(x - 2.4, y + 0.28 * STROKE.high);
          g.lineTo(x + 3 * STROKE.next + 2.6, y - 0.3 * STROKE.high);
        }
        g.stroke();
      }
      g.restore();
    },
  };
}
