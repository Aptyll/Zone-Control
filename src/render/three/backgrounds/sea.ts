import { BufferAttribute, Mesh, SphereGeometry, Vector3 } from 'three';
import { Shape, around, dice, rgb, ring, type Kit } from './kit';
import { hills, land, ridges } from './land';
import { SEA as S } from './style';

/** Light from the surface, broken up by the waves. */
const SKY = /* glsl */ `
  float at = aside(r), up = max(r.y, 0.0);
  float rays = noise(vec2(at * 0.9 + up * 0.35 + uTime * 0.0016, uTime * 0.0021)).r * 0.6 + noise(vec2(at * 3.1 + up * 1.1 - uTime * 0.0024, 0.4)).g * 0.4;
  c *= 0.75 + 1.9 * smoothstep(0.42, 0.72, rays) * smoothstep(-0.02, 0.3, up);`;

/** A dome of glass at the bottom of the sea. */
export function sea(kit: Kit): void {
  kit.sky(SKY);
  const roll = dice(61);
  const D = S.dome;
  const top = Math.acos(-D.up / D.radius); // from the zenith down to the ground
  const at = (k: number, a: number): Vector3 => around(a, Math.sin(k) * D.radius, D.up + Math.cos(k) * D.radius);

  // one rib with the piece of every ring that belongs to it
  const steel = kit.solid({ color: S.steel, open: true });
  const rib = new Shape();
  const step = (2 * Math.PI) / D.ribs;
  const parts = D.rings * 3;
  for (let i = 0; i < parts; i++) {
    const [a, b] = [(top * (i + 0.35)) / (parts + 0.35), (top * (i + 1.35)) / (parts + 0.35)];
    rib.bar(at(a, 0), at(b, 0), D.wide, D.wide * 1.4, 1, at(a, 0).setY(at(a, 0).y - D.up));
  }
  for (let i = 1; i <= D.rings; i++) {
    const k = (top * i) / D.rings - 0.012, over = (top * (i - 1)) / D.rings - 0.012;
    const out = at(k, 0).setY(at(k, 0).y - D.up);
    rib.bar(at(k, -step), at(k, 0), D.wide * 0.5, D.wide * 0.8, 0.85, out);
    if (i > 1) rib.bar(at(k, i % 2 ? -step : 0), at(over, i % 2 ? 0 : -step), D.wide * 0.34, D.wide * 0.5, 0.75, out);
  }
  kit.room.add(rib.mesh(steel, ring(D.ribs)));

  // the bottom of the sea
  const rock = kit.solid({
    color: S.rock,
    paint: 'c *= 0.6 + 0.8 * noise(P.xz * 0.008 + P.y * 0.01).a;',
    light: /* glsl */ `
      float dance = noise(P.xz * 0.012 + uTime * 0.004).a * noise(P.zx * 0.017 - uTime * 0.005).a;
      light = ${rgb('#8fd0d8')} * (0.1 + (0.16 + 1.1 * dance) * max(0.0, N.y));`,
  });
  kit.room.add(land(rock, 104, 900, 300, 60, (a, r, x, z) => {
    const rise = Math.min(1, Math.max(0, (r - 230) / 260));
    return -6 + rise * (0.35 + 0.65 * Math.min(1, (Math.abs(a) / 0.5) ** 2)) * 62 * ridges(x / 170 + 5, z / 170, 21) ** 1.4 + 1.6 * hills(x / 19, z / 19, 8) * Math.min(1, (r - 104) / 40);
  }));

  // other domes far away, with their windows lit
  const far = kit.solid({
    color: S.glass,
    paint: 'c *= 0.55 + 0.45 * pow(1.0 - abs(dot(N, -ray)), 2.0) * 2.0;', // glass shows most where it is seen from the side
    light: 'light = vec3(0.12 + 0.5 * max(0.0, N.y) * max(0.0, N.y));',
  });
  const lamps: Array<readonly [Vector3, number, number]> = [];
  for (const [degrees, r, size] of S.others) {
    const g = new SphereGeometry(size, 40, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    g.setAttribute('tone', new BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1));
    const m = new Mesh(g, far);
    m.position.copy(around((-degrees * Math.PI) / 180, r, -5));
    m.renderOrder = 10;
    kit.room.add(m);
    for (let row = 0; row < 3; row++) for (let i = 0; i < 30; i++) if (roll() < 0.6) {
      const [b, k] = [(i / 30) * Math.PI * 2, 0.12 + row * 0.17];
      lamps.push([new Vector3(Math.cos(b) * Math.cos(k), Math.sin(k), Math.sin(b) * Math.cos(k)).multiplyScalar(size * 1.01).add(m.position), 0.42, 0.4 + roll() * 0.45]);
    }
  }
  kit.room.add(kit.lamps(lamps, rgb(S.lamp)));
  kit.room.add(kit.motes({ count: 220, size: 0.05, room: [70, 26, 70], drift: [0.15, 0.22, 0.05], color: rgb('#a9d6da', 0.35), wander: 0.6 }));
}
