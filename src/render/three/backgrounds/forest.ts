import { BufferAttribute, BufferGeometry, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { around, dice, rgb, type Kit } from './kit';
import { hills, land } from './land';
import { FOREST as S } from './style';

/** One trunk with roots like the fins of a rocket, 1 thick at breast height and `tall` high, and a few branches where the picture ends. */
function trunk(seed: number, tall: number): BufferGeometry {
  const roll = dice(seed);
  const position: number[] = [];
  const index: number[] = [];
  /** A tube along `way`, whose radius may differ all around. */
  const tube = (way: (t: number) => Vector3, radius: (t: number, a: number) => number, rings: number, sides: number) => {
    const start = position.length / 3;
    for (let j = 0; j <= rings; j++) {
      const t = j / rings;
      const at = way(t);
      const along = way(Math.min(1, t + 0.01)).sub(way(Math.max(0, t - 0.01))).normalize();
      const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along);
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const p = new Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(radius(t, i === sides ? 0 : a)).applyQuaternion(turn).add(at);
        position.push(p.x, p.y, p.z);
        if (i === sides || j === rings) continue;
        const v = start + j * (sides + 1) + i;
        index.push(v, v + sides + 1, v + 1, v + 1, v + sides + 1, v + sides + 2);
      }
    }
  };
  const lean = new Vector3((roll() - 0.5) * 0.16, 1, (roll() - 0.5) * 0.16);
  const bend = roll() * 7;
  const way = (y: number) => new Vector3(lean.x * y + Math.sin(y * 0.16 + bend) * 0.3, y, lean.z * y + Math.cos(y * 0.13 + bend) * 0.3);
  const fins = Array.from({ length: 5 + Math.floor(roll() * 3) }, (_, i, all = 5) => ({ a: (i / all) * Math.PI * 2 + roll() * 0.7, k: 1.0 + roll() * 1.9 }));
  tube((t) => way(t * t * tall - 0.4), (t, a) => {
    const y = t * t * tall;
    let r = 1 - 0.35 * Math.min(1, y / tall) + 0.45 * Math.exp(-y / 0.8);
    for (const f of fins) r += f.k * Math.max(0, Math.cos(a - f.a)) ** 9 * Math.exp(-y / (0.35 + f.k * 0.28));
    return r + 0.06 * Math.sin(a * 5 + y * 0.4) + 0.04 * Math.sin(a * 11 - y * 0.3);
  }, 22, 26);
  for (let k = 0; k < 4; k++) {
    const y = 2.4 + roll() * 9;
    const a = roll() * Math.PI * 2;
    const long = 5 + roll() * 6;
    const rise = 0.15 + roll() * 0.7;
    const from = way(y);
    tube((t) => from.clone().add(new Vector3(Math.cos(a) * long * t, long * (rise * t + 0.35 * t * t), Math.sin(a) * long * t)), (t) => 0.34 * (1 - t) ** 0.8 + 0.03, 7, 7);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('tone', new BufferAttribute(new Float32Array(position.length / 3).fill(1), 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Giant old trees in the mist. */
export function forest(kit: Kit): void {
  kit.sky(/* glsl */ `
    float at = aside(r);
    c *= 0.82 + 0.36 * noise(vec2(at * 0.7, r.y * 0.5 + uTime * 0.0006)).r;`);
  const roll = dice(29);
  const bark = kit.solid({
    color: S.bark,
    paint: /* glsl */ `
      float grain_ = noise(vec2(atan(vN.x, vN.z) * 0.9, P.y * 0.006)).a;
      c *= 0.55 + 0.9 * grain_;
      c = mix(c, ${rgb(S.moss)}, smoothstep(0.35, 0.75, noise(P.xz * 0.02 + P.y * 0.011).g + 0.35 * N.y + 0.25 * exp(-max(P.y, 0.0) / 9.0)) * 0.7);`,
    light: /* glsl */ `
      vec3 F = vec3(uFront.x, 0.0, uFront.y), R = vec3(-uFront.y, 0.0, uFront.x);
      light = vec3(0.13 + 0.09 * N.y) + ${rgb(S.shaft, 1.1)} * pow(max(0.0, dot(N, normalize(F * 0.55 - R * 0.55 + vec3(0.0, 0.6, 0.0)))), 1.5);`,
  });
  const T = S.trees;
  const kinds = [3, 17, 41].map((seed) => trunk(seed, 16));
  const places: Matrix4[][] = kinds.map(() => []);
  const taken: Vector3[] = [];
  for (let i = 0, tries = 0; i < T.count && tries < 4000; tries++) {
    const a = (roll() * 2 - 1) * Math.PI;
    const r = Math.sqrt(T.from ** 2 + roll() * (T.to ** 2 - T.from ** 2));
    if (Math.abs(a) < (T.gate * Math.PI) / 180 && r < 360) continue;
    const at = around(a, r, -6);
    if (taken.some((p) => p.distanceTo(at) < T.apart)) continue;
    taken.push(at);
    const thick = T.thick[0] + (T.thick[1] - T.thick[0]) * roll() ** 1.6;
    places[i % kinds.length].push(new Matrix4().compose(at, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), roll() * 7), new Vector3(thick, T.tall / 16, thick)));
    i++;
  }
  kinds.forEach((g, k) => {
    const m = new InstancedMesh(g, bark, places[k].length);
    places[k].forEach((at, i) => m.setMatrixAt(i, at));
    m.frustumCulled = false;
    m.renderOrder = 10;
    kit.room.add(m);
  });
  const ground = kit.solid({
    color: S.earth,
    paint: 'c *= 0.6 + 0.8 * noise(P.xz * 0.013).r; c = mix(c, MOSS, smoothstep(0.45, 0.7, noise(P.xz * 0.004 + 0.3).g) * 0.8);'.replace('MOSS', rgb(S.moss)),
    light: 'light = vec3(0.16 + 0.12 * N.y);',
  });
  kit.room.add(land(ground, 104, 700, 240, 50, (_, r, x, z) => -5 + Math.min(1, (r - 104) / 50) * (3.5 * hills(x / 60, z / 60, 3) + 1.4 * hills(x / 17, z / 17, 4) + 1.5)));
  // light that comes down between the trees
  kit.room.add(kit.shafts(Array.from({ length: 15 }, () => [around((roll() * 2 - 1) * 0.75, 170 + roll() * 260, -5), 9 + roll() * 16, 0.4 + roll() * 0.6] as const), rgb(S.shaft, S.shafts), [0.42, 1]));
  kit.room.add(kit.motes({ count: 70, size: 0.07, room: [90, 16, 90], drift: [0.35, 0.12, 0.2], color: rgb(S.spark, 0.9), wander: 1.6 }));
}
