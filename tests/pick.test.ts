import { beforeEach, describe, expect, it } from 'vitest';
import { ST, UT } from '../src/config';
import type { Game } from '../src/game';
import { enemyUnitAt, inBox, loadableAt, otherAt, ownStructureAt, ownUnitAt, repairableAt, targetAt, unitAt } from '../src/input/pick';
import { Camera } from '../src/render/camera';
import type { Structure, Unit } from '../src/sim/entities';
import { World } from '../src/sim/world';

const near = { units: 0.4, px: 7 };
const exact = { units: 0.1, px: 3 };
const KY = Math.sin(Math.PI / 3); // the camera's tilt
let w: World;
let g: Game;
let selected: Set<number>;
/** Partners who share control. */
let sharing: number[];
/** What the player only hears of from a sensor tower, or remembers. */
let vague: Array<Unit | Structure>;

/** Just enough of a game: player 0 looks at the board through a tilted camera, and soldiers stand 2.2 high on the screen. */
beforeEach(() => {
  w = new World({ seed: 5, humanPlayer: true, mode: 'teams' });
  const cam = new Camera();
  cam.ky = KY;
  selected = new Set();
  sharing = [];
  vague = [];
  const has = (builder: boolean) => () => [...selected].some((id) => (w.units[id].type === UT.Builder) === builder);
  g = {
    world: w, cam, human: 0, mine: (p: number) => p === 0, may: (p: number) => p === 0 || sharing.includes(p),
    unitVisible: () => true, buildings: () => w.structures.filter((s) => s.alive), inSight: (t: Unit | Structure) => t.alive && !vague.includes(t),
    selectionHasArmy: has(false), selectionHasBuilder: has(true),
    view: { unitRise: () => 2.2, roofRise: () => 1.2 },
  } as unknown as Game;
});
const put = (x: number, y: number, owner = 0, type: Unit['type'] = UT.Trooper): Unit => w.spawnUnit(owner, type, x, y)!;

describe('what the mouse touches', () => {
  it('finds a soldier from its boots to the top of its head, and not above', () => {
    const u = put(80, 80);
    const up = (h: number) => ownUnitAt(g, 80, 80 - h / KY)?.id;
    for (const h of [0, 1.1, 2.2]) expect(up(h)).toBe(u.id);
    expect(up(2.2 + 0.6)).toBeUndefined();
    g.view.unitRise = () => 0; // straight from above there is only the circle
    expect(up(2.2)).toBeUndefined();
  });

  it('takes the closest of several', () => {
    const a = put(80, 80);
    const b = put(81.4, 80);
    expect(ownUnitAt(g, 80.6, 80)?.id).toBe(a.id);
    expect(ownUnitAt(g, 80.8, 80)?.id).toBe(b.id);
  });

  it('is generous with a right-click and exact with A', () => {
    const foe = put(80, 80, 2);
    const beside = 80 + foe.radius + 0.3;
    expect(enemyUnitAt(g, beside, 80, near)?.id).toBe(foe.id);
    expect(enemyUnitAt(g, beside, 80, exact)).toBeNull();
    // far away a fingertip covers more ground
    g.cam.zoom = 5;
    expect(enemyUnitAt(g, 80 + foe.radius + 1.2, 80, near)?.id).toBe(foe.id);
  });

  it('never finds soldiers inside a bunker', () => {
    const u = put(80, 80);
    u.inside = 0;
    expect(unitAt(g, 80, 80, near, () => true)).toBeNull();
  });

  it('finds a building by its walls and roof, and the one in front first', () => {
    const back = w.addStructure(0, ST.Bunker, 80, 80, true);
    const front = w.addStructure(0, ST.Bunker, 80, 80 + 2 * back.look + 0.2, true);
    expect(ownStructureAt(g, 80, 80 - back.look - 1.2 / KY)?.id).toBe(back.id);
    expect(ownStructureAt(g, 80, 80 + back.look - 0.2)?.id).toBe(front.id);
    expect(ownStructureAt(g, 80, front.y + front.look + 1)).toBeNull();
  });
});

describe('what a click would do', () => {
  it('finds an enemy to attack, or just to look at', () => {
    const foe = put(80, 80, 2);
    expect(targetAt(g, 80, 80, 'normal')).toBe(foe);
    expect(targetAt(g, 80, 80, 'attack')).toBe(foe);
    expect(targetAt(g, 80, 80, 'move')).toBeNull();
    // the signal of a sensor tower is good enough to shoot at, but shows no numbers
    vague = [foe];
    expect(targetAt(g, 80, 80, 'normal')).toBeNull();
    selected.add(put(60, 60).id);
    expect(targetAt(g, 80, 80, 'normal')).toBe(foe);
  });

  it('looks at soldiers and buildings of everybody else, never at what the player commands', () => {
    const own = put(80, 80);
    const partner = put(90, 80, 1);
    const post = w.addStructure(2, ST.Bunker, 110, 80, true);
    expect([otherAt(g, 80, 80), otherAt(g, 90, 80), otherAt(g, 110, 80), otherAt(g, 100, 60)]).toEqual([null, partner, post, null]);
    expect(targetAt(g, 80, 80, 'normal')).toBe(own);
    expect(targetAt(g, 90, 80, 'normal')).toBe(partner);
    sharing = [1];
    expect(otherAt(g, 90, 80)).toBeNull();
    vague = [post];
    expect(otherAt(g, 110, 80)).toBeNull();
  });

  it('knows who fits into a bunker and what a Builder can work on', () => {
    const builder = put(80, 80, 0, UT.Builder);
    expect(loadableAt(g, 80, 80)).toBeNull();
    const soldier = put(80.5, 80);
    expect(loadableAt(g, 80, 80)).toBe(soldier);
    const b = w.addStructure(0, ST.Bunker, 100, 60, true);
    expect(repairableAt(g, 100, 60)).toBeNull();
    b.hp -= 100;
    expect(repairableAt(g, 100, 60)).toBe(b);
    // a partner's damaged building is not the player's, but their Builder may repair it
    const theirs = w.addStructure(1, ST.Bunker, 120, 60, true);
    theirs.hp -= 100;
    vague = [theirs];
    expect(targetAt(g, 120, 60, 'normal')).toBeNull();
    selected.add(builder.id);
    expect(targetAt(g, 120, 60, 'normal')).toBe(theirs);
  });

  it('boxes soldiers before Builders before buildings', () => {
    const box = { x0: 70, y0: 70, x1: 90, y1: 90 };
    const b = w.addStructure(0, ST.Bunker, 80, 80, true);
    expect(inBox(g, box)).toEqual({ units: [], structs: [b.id] });
    const builder = put(74, 74, 0, UT.Builder);
    expect(inBox(g, box)).toEqual({ units: [builder.id], structs: [] });
    const soldier = put(76, 74);
    put(78, 74, 2);
    expect(inBox(g, box)).toEqual({ units: [soldier.id], structs: [] });
    // touching the head is enough
    const below = put(72, 90 + 2.1 / KY);
    expect(inBox(g, box).units).toEqual([soldier.id, below.id]);
  });

  it('takes the army of a partner who shares control, but the own one first', () => {
    const box = { x0: 70, y0: 70, x1: 90, y1: 90 };
    const theirs = [put(74, 74, 1).id, put(76, 74, 1).id];
    const post = w.addStructure(1, ST.Bunker, 82, 82, true);
    expect(inBox(g, box)).toEqual({ units: [], structs: [] });
    expect([ownUnitAt(g, 74, 74), targetAt(g, 74, 74, 'normal')]).toEqual([null, w.units[theirs[0]]]);
    sharing = [1];
    expect(inBox(g, box)).toEqual({ units: theirs, structs: [] });
    expect([ownUnitAt(g, 74, 74)?.id, ownStructureAt(g, 82, 82)?.id, targetAt(g, 74, 74, 'normal')]).toEqual([theirs[0], post.id, w.units[theirs[0]]]);
    const own = put(78, 74);
    expect(inBox(g, box)).toEqual({ units: [own.id], structs: [] });
  });
});
