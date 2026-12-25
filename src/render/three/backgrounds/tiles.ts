import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh } from 'three';
import { MAP } from '../../../config';
import { MID, n, rgb, type Kit } from './kit';
import { TILES as S } from './style';

const [SIDE, TOP] = [0, 1];
const WIDE = S.tile - S.gap;

/** Height of a tile above the ground, before anything moves. The same hills every time. */
function land(x: number, z: number, i: number, j: number): number {
  const random = (a: number, b: number) => {
    const s = Math.sin(a * 127.1 + b * 311.7 + 51.9) * 43758.5453;
    return s - Math.floor(s);
  };
  const smooth = (v: number) => v * v * (3 - 2 * v);
  const noise = (a: number, b: number) => {
    const [i0, j0] = [Math.floor(a), Math.floor(b)];
    const [f, g] = [smooth(a - i0), smooth(b - j0)];
    return (random(i0, j0) * (1 - f) + random(i0 + 1, j0) * f) * (1 - g) + (random(i0, j0 + 1) * (1 - f) + random(i0 + 1, j0 + 1) * f) * g;
  };
  const [a, b] = [x * S.hills, z * S.hills];
  const hill = 0.62 * noise(a, b) + 0.28 * noise(a * 2.3 + 7, b * 2.3) + 0.1 * noise(a * 5, b * 5 + 3);
  const away = Math.max(0, Math.hypot(x - MID, z - MID) - S.from);
  return S.amp * smooth(Math.min(1, away / S.climb)) * (4 + away * S.taper) * Math.max(0.05, (hill - S.sink) * 1.75) ** S.steep * (1 - S.jitter / 2 + S.jitter * random(i * 3.1, j * 1.7));
}

/** Tiles like those of the board all around it, as towers in the haze. */
export function tiles(kit: Kit): void {
  kit.sky();
  const spots: number[] = [];
  const reach = Math.ceil(S.end / S.tile);
  for (let i = -reach; i < reach + MAP.size / S.tile; i++) for (let j = -reach; j < reach + MAP.size / S.tile; j++) {
    const [x, z] = [(i + 0.5) * S.tile, (j + 0.5) * S.tile];
    if (Math.max(Math.abs(x - MID), Math.abs(z - MID)) < MID + S.tile * 0.3 || Math.hypot(x - MID, z - MID) > S.end) continue;
    spots.push(x, z, land(x, z, i, j));
  }

  // a box without a bottom, from 0 to 1 in each direction
  const g = new InstancedBufferGeometry();
  const [position, normal, uv, kind]: number[][] = [[], [], [], []];
  const face = (corners: number[][], out: number[], k: number) => {
    for (const c of [0, 1, 2, 0, 2, 3]) {
      position.push(...corners[c]);
      normal.push(...out);
      uv.push(...[[0, 0], [1, 0], [1, 1], [0, 1]][c]);
      kind.push(k);
    }
  };
  face([[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [0, 0, 1], SIDE);
  face([[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], [1, 0, 0], SIDE);
  face([[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], [0, 0, -1], SIDE);
  face([[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], [-1, 0, 0], SIDE);
  face([[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], [0, 1, 0], TOP);
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('kind', new BufferAttribute(new Float32Array(kind), 1));
  g.setAttribute('spot', new InstancedBufferAttribute(new Float32Array(spots), 3));
  g.instanceCount = spots.length / 3;

  const material = kit.solid({
    color: S.color,
    attributes: 'attribute vec3 spot; // middle and height',
    extra: 'flat varying float vTall, vLuck;',
    move: /* glsl */ `
      vec2 from = spot.xy - ${n(MID)};
      float away = max(0.0, length(from) - ${n(S.from)});
      // lower where the light comes from
      float gate = mix(${n(S.gate.low)}, 1.0, smoothstep(0.4, 1.0, abs(aside(vec3(from.x, 0.0, from.y))) / ${n((S.gate.wide * Math.PI) / 180)}));
      float id = hash(spot.xy * 0.37), beat = uTime / ${n(S.move.every)} + id * 7.0, turn = floor(beat);
      float by = mix(hash(vec2(id, turn)), hash(vec2(id, turn + 1.0)), smoothstep(0.0, ${n(S.move.glide)}, fract(beat)));
      float steps = round(spot.z * gate / ${n(S.step)}) + by * ${n(S.move.by)} * min(1.0, away / 40.0) - 1.0 - (1.0 - min(1.0, away / 12.0)) * id;
      vTall = steps * ${n(S.step)};
      at = vec3(spot.x + (position.x - 0.5) * ${n(WIDE)}, mix(${n(S.ground)}, vTall, position.y), spot.y + (position.z - 0.5) * ${n(WIDE)});
      out_ = normal;
      vLuck = hash(vec2(id, 5.0));
      vTone = 0.7 + 0.2 * id;
      vQ = vec2(uv.x * ${n(WIDE)}, vKind == ${SIDE} ? at.y : uv.y * ${n(WIDE)});`,
    paint: /* glsl */ `
      if (vKind == ${SIDE}) {
        float e = min(q.x, ${n(WIDE)} - q.x), top = vTall - q.y;
        c *= (0.8 + 0.4 * vLuck) * (0.55 + 0.75 * exp(-top / 9.0)) * (1.0 - 0.5 * smoothstep(0.7, 0.0, e));
        c += ${rgb(S.color, S.edge * 2)} * vTone * line(top - 0.28, 0.28, fw.y);
        c *= 1.0 - 0.4 * line(top - 2.6, 0.12, fw.y);
        glow += ${rgb(S.lamp, S.light)} * step(vLuck, ${n(S.lit)}) * line(top - 1.5, 0.2, fw.y) * step(1.0, e);
      } else { // with the thin frame that the tiles of the board have
        vec2 l = abs(q - ${n(WIDE / 2)});
        c *= 1.25;
        c += ${rgb(S.color, 0.5)} * vTone * line(${n(WIDE / 2)} - max(l.x, l.y) - ${n(S.tile * 0.076)}, 0.07, max(fw.x, fw.y));
      }`,
  });
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  mesh.matrixAutoUpdate = false; // the spots are places in the world
  kit.ground.add(mesh);
}
