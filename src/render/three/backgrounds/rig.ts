import { Vector3 } from 'three';
import { MID, Shape, around, n, rgb, ring, type Kit } from './kit';
import { RIG } from './style';

/** What a face is painted as. */
const [PLAIN, LOWER, UPPER, GALLERY, PILLAR, FLOOR, LIGHT] = [0, 1, 2, 3, 4, 5, 6];

const { radius: R, height: H, sides: SIDES, gallery: [LOW, HIGH] } = RIG;
const HALF = Math.PI / SIDES;

const PAINT = /* glsl */ `
  if (vKind == ${LOWER}) { // plates, the same on both sides of a big door
    float y = P.y - 2.2, x = abs(q.x), col = x < 13.0 ? 0.0 : x < 22.0 ? 1.0 : x < 31.0 ? 2.0 : 3.0;
    c *= 0.86 + 0.24 * hash(vec2(col * sign(q.x), vSide + 3.0));
    c *= 1.0 - 0.7 * line(min(min(abs(x - 13.0), abs(x - 22.0)), abs(x - 31.0)), 0.22, fw.x);
    if (col > 0.5) c *= 1.0 - 0.6 * line(repeat(y - 1.5, 7.5), 0.18, fw.y);
    else {
      float top = 14.5 - max(0.0, x - 8.5) * 0.9, leaf = below(y, top - 1.4, fw.y) * below(x, 11.4, fw.x);
      c *= mix(1.12, 0.55, below(y, top, fw.y)) * mix(1.0, 1.25, leaf);
      c *= 1.0 - leaf * max(0.8 * line(q.x, 0.25, fw.x), 0.5 * line(repeat(y - x * 0.35, 4.6), 0.22, fw.y));
    }
    c += ${rgb(RIG.wall, RIG.feet * 0.5)} * exp(-q.x * q.x / 300.0 - max(0.0, 18.0 - y) / 7.0);
  } else if (vKind == ${UPPER}) { // tall plates, and a slit in the middle that some sides have lit
    float y = P.y - ${n(HIGH + 1.6)}, x = abs(q.x), h = hash(vec2(floor(x / 7.8) * sign(q.x), vSide + 11.0));
    c *= 0.88 + 0.2 * h;
    c *= 1.0 - 0.65 * line(repeat(x, 7.8), 0.2, fw.x);
    c *= 1.0 - 0.5 * line(y - 5.0 - step(0.5, h) * 6.0, 0.2, fw.y);
    c *= 1.0 - 0.7 * below(x, 1.35, fw.x) * below(2.2, y, fw.y) * below(y, 15.8, fw.y);
    glow += ${rgb(RIG.lamp, RIG.slits)} * line(x, 0.32, fw.x) * below(3.3, y, fw.y) * below(y, 14.7, fw.y) * step(hash(vec2(vSide, 4.0)), 0.5);
  } else if (vKind == ${GALLERY}) { // rooms with a window behind the railing, a few with the light on
    float x = repeat(q.x, 13.0), y = P.y - ${n(LOW)}, lit = step(hash(vec2(floor(q.x / 13.0 + 0.5), vSide + 1.0)), 0.25);
    float pane = below(abs(x), 5.2, fw.x) * below(1.4, y, fw.y) * below(y, 5.5, fw.y) * (1.0 - line(abs(x) - 1.75, 0.2, fw.x));
    c *= 0.6 - 0.25 * pane * (1.0 - lit);
    glow += ${rgb(RIG.lamp, RIG.rooms)} * vec3(1.0, 0.95, 0.88) * lit * pane * (0.55 + 0.1 * y);
  } else if (vKind == ${PILLAR}) { // lit from its foot
    c *= 1.0 - 0.45 * line(repeat(P.y - 3.0, 13.0), 0.2, fw.y);
    float inward = clamp(dot(N, normalize(vec3(${n(MID)} - P.x, 0.0, ${n(MID)} - P.z))), 0.0, 1.0);
    c += ${rgb(RIG.wall, RIG.feet)} * ${rgb(RIG.lamp)} * exp(-max(0.0, P.y - 2.0) / 11.0) * (0.35 + 0.65 * inward);
  } else if (vKind == ${FLOOR}) { // tiles like those of the board, lit by it
    vec2 tile = fract(P.xz / 25.0) - 0.5;
    float edge = 12.5 - 25.0 * max(abs(tile.x), abs(tile.y)), wide = sqrt(length(dFdx(P.xz)) * length(dFdy(P.xz)));
    float away = max(max(abs(P.x - ${n(MID)}), abs(P.z - ${n(MID)})) - ${n(MID)}, 0.0);
    c *= (0.9 + 0.2 * hash(floor(P.xz / 25.0))) * (1.0 - 0.8 * line(edge, 0.2, wide));
    c += ${rgb(RIG.wall, 0.35)} * line(edge - 1.9, 0.09, wide);
    c *= 0.6 + 1.3 * exp(-away / 60.0) * smoothstep(0.02, 0.25, -ray.y);
  } else if (vKind == ${LIGHT}) {
    glow += ${rgb(RIG.lamp)} * vTone;
    c = vec3(0.0);
  }`;

/** A round training hall: doors, pillars, a gallery, a ceiling, and a ring of lamps over the arena. */
export function rig(kit: Kit): (eye: Vector3) => void {
  kit.sky();
  const steel = kit.solid({ paint: PAINT, color: RIG.wall, open: true });

  // one side of the hall, which has its door in the north and a pillar at the left corner
  const side = new Shape();
  const roof = new Shape();
  side.wall(HALF, [[R - 5, RIG.floor, PLAIN, 0.6], [R - 5, 2.2, PLAIN, 1.1], [R, 2.2, LOWER, 1], [R, LOW, PLAIN, 0.6], [R + 13, LOW, GALLERY, 0.55], [R + 13, HIGH, PLAIN, 0.3], [R - 2, HIGH, PLAIN, 0.9], [R - 2, HIGH + 1.6, PLAIN, 0.7], [R + 1, HIGH + 1.6, UPPER, 1.02], [R - 3, H]]);
  side.wall(HALF, [[R - 5.1, 1.5, LIGHT, 0.05], [R - 5.1, 1.9]]); // a thin line where the wall meets the floor
  side.wall(HALF, [[R + 1.4, LOW + 1.9, PLAIN, 1.5], [R + 1.4, LOW + 2.3]]); // railing
  for (let i = 0; i < 5; i++) {
    const a = ((i - 2) / 3) * HALF;
    side.bar(around(a, R + 1.3, LOW), around(a, R + 1.3, LOW + 2), 0.35, 0.35, 1, new Vector3(1, 0, 0));
  }
  const pillar = [[R + 2, -5], [R - 27, -5], [R - 27, 1.5], [R - 14, 17], [R - 14, 29], [R - 34, H - 3], [R - 34, H + 2], [R + 2, H + 2]] as const;
  side.fin([...pillar].reverse(), HALF, 6.4, PILLAR, 1.05);
  side.fin([[R - 13, 2.4], [R - 29, 2.4], [R - 29, -5], [R - 13, -5]].reverse() as Array<[number, number]>, HALF, 9.5, PLAIN, 0.75);
  roof.fin([[R - 30, H], [60, H], [60, H - 4], [R - 30, H - 4]], HALF, 3, PLAIN, 0.75);
  roof.wall(HALF, [[R, H, PLAIN, 0.45], [40, H]]);
  for (let r = R - 45; r > 120; r -= 42) roof.wall(HALF, [[r + 1.6, H, PLAIN, 0.5], [r + 1.6, H - 2.6, PLAIN, 0.9], [r - 1.6, H - 2.6, PLAIN, 0.5], [r - 1.6, H]]);

  // the ring of lamps: two girders next to each other, tied together, hanging from the ceiling
  const { radius, height: low, tall, deep, bays } = RIG.ring;
  const high = low + tall;
  const at = (k: number, r: number, y: number) => around(-HALF, r / Math.cos(HALF), y).lerp(around(HALF, r / Math.cos(HALF), y), k);
  for (const r of [radius, radius + deep]) {
    const tone = r === radius ? 1.3 : 0.9;
    for (const y of [low, high]) side.bar(at(0, r, y), at(1, r, y), 0.8, 0.9, tone);
    for (let k = 0; k < bays; k++) {
      side.bar(at(k / bays, r, low), at((k + 0.5) / bays, r, high), 0.45, 0.6, tone * 0.9);
      side.bar(at((k + 0.5) / bays, r, high), at((k + 1) / bays, r, low), 0.45, 0.6, tone * 0.9);
    }
  }
  for (let k = 0; k < bays; k++) for (const y of [low, high]) side.bar(at(k / bays, radius, y), at(k / bays, radius + deep, y), 0.4, 0.4, 0.7);
  side.bar(at(0, radius + deep / 2, high), at(0, radius + deep / 2, H), 0.5, 0.5, 0.6, new Vector3(1, 0, 0));
  side.bar(at(0.5, radius - 1, low + 0.4), at(0.5, radius - 1, low - 2), 3.4, 3, 0.8, new Vector3(0, 0, 1));

  const all = ring(SIDES);
  const ceiling = roof.mesh(steel, all);
  const lamps = all.map((turn) => [at(0.5, radius - 2.8, low - 2.2).applyMatrix4(turn), 1.45, RIG.bulbs] as const);
  // small lights in some rooms of the gallery, for scale
  const rooms = all.filter((_, i) => i % 2 === 0).map((turn) => [around(0, R + 9, HIGH - 1).applyMatrix4(turn), 0.8, 0.35] as const);
  kit.room.add(
    side.mesh(steel, all), ceiling,
    kit.cones(all.map((turn) => [at(0.5, radius - 1, low - 1.4).applyMatrix4(turn), 20] as const), rgb(RIG.lamp, RIG.cones), RIG.floor),
    kit.lamps([...lamps, ...rooms], rgb(RIG.lamp)),
  );

  const ground = new Shape();
  const far = 1600;
  ground.quad([new Vector3(-far, RIG.floor, far), new Vector3(far, RIG.floor, far), new Vector3(far, RIG.floor, -far), new Vector3(-far, RIG.floor, -far)], [[0, 0], [1, 0], [1, 1], [0, 1]], FLOOR, 0.4);
  kit.ground.add(ground.mesh(steel));

  return (eye) => {
    ceiling.visible = eye.y < H - 3; // a camera on its way up leaves through it
  };
}
