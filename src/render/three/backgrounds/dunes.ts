import { n, rgb, type Kit } from './kit';
import { hills, land } from './land';
import { DUNES as S } from './style';

const rad = (degrees: number): string => n((degrees * Math.PI) / 180);
const { sun: SUN, land: L } = S;

const SKY = /* glsl */ `
  vec2 at = vec2(aside(r), asin(r.y));
  float to = length(at - vec2(${rad(SUN.aside)}, ${rad(SUN.up)})), px = length(fwidth(at)) * 0.7071;
  // long clouds, brighter below where the light still reaches them
  vec2 way = vec2(at.x * 0.35 + uTime * 0.0004, at.y * 3.1);
  float a = noise(way + noise(way * 0.7 + 0.3).rg * 0.12).r, b = noise(way + vec2(0.0, 0.045)).g;
  float veil = smoothstep(0.46, 0.7, a) * smoothstep(0.02, 0.09, at.y);
  c = mix(c, ${rgb(S.cloud)} * (0.25 + 1.1 * exp(-at.y * 9.0) * (0.5 + b)), veil * 0.55);
  // the sun: darker and redder below, where more dust is before it, and a little darker toward its edge
  float low = clamp((at.y - ${rad(SUN.up)}) / ${rad(SUN.size)} * 0.5 + 0.5, 0.0, 1.0), rim = to / ${rad(SUN.size)};
  vec3 disc = mix(vec3(0.5, 0.36, 0.3), vec3(1.0), smoothstep(-0.1, 0.9, low)) * (1.0 - 0.3 * rim * rim);
  c += ${rgb(SUN.color, SUN.bright)} * (clamp(0.5 - (to - ${rad(SUN.size)}) / px, 0.0, 1.0) * disc * (1.0 - 0.6 * veil) + 0.17 * exp(-to * to / 0.004) + 0.12 * exp(-to * to / 0.03));`;

/** One row of dunes after the other: up slowly on the side of the wind, and down steeply behind the crest. */
function rows(x: number, z: number, long: number, seed: number): number {
  const wander = 0.75 * hills(x / (long * 2.6), z / (long * 2.6), seed) + 0.12 * hills(x / (long * 0.7), z / (long * 0.7), seed + 1);
  const p = (x * 0.93 + z * 0.37) / long + wander + 50;
  const f = p - Math.floor(p);
  const up = f < 0.68 ? (f / 0.68) ** 1.7 : (1 - (f - 0.68) / 0.32) ** 1.25;
  return up * (0.45 + 0.75 * (0.5 + 0.5 * hills(x / (long * 1.9) + 9, z / (long * 1.9), seed + 2)));
}

/** A desert in the last light of the day. */
export function dunes(kit: Kit): void {
  kit.sky(SKY);
  const sand = kit.solid({
    color: S.sand,
    paint: 'c *= 0.9 + 0.2 * noise(P.xz * 0.006).r;',
    light: /* glsl */ `
      vec3 sun = normalize(vec3(uFront.x, 0.0, uFront.y) * 0.45 + vec3(-uFront.y, 0.0, uFront.x) * -0.9 + vec3(0.0, 0.3, 0.0));
      light = ${rgb(S.light, S.bright)} * smoothstep(0.0, 0.8, dot(N, sun)) + ${rgb(S.shade, S.dark)} * (0.6 + 0.4 * N.y);`,
  });
  kit.room.add(land(sand, 104, L.end, 360, 90, (_, r, x, z) => {
    const k = Math.min(1, Math.max(0, (r - L.from) / (L.to - L.from)));
    return L.ground + k * k * (3 - 2 * k) * L.high[0] * rows(x, z, L.long[0], 5) + Math.min(1, (r - 104) / 60) * L.high[1] * rows(x, z, L.long[1], 11);
  }));
}
