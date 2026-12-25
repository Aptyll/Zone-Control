import { STARS, n, rgb, type Kit } from './kit';
import { hills, land, ridges } from './land';
import { AURORA as S } from './style';

/** A curtain of light across the sky: a wandering lower edge, folds along it, and rays that fade upward. */
const CURTAINS = /* glsl */ `
  ${STARS}
  vec3 curtain(float at, float up, float edge, float tall, float fine, float seed) {
    float t = uTime * ${n(S.drift)};
    vec4 sway = noise(vec2(at * 0.16 * fine + seed, t * 0.6 + seed));
    float along = at * fine + (sway.g - 0.5) * 1.7; // it swings back and forth, so its folds bunch up in places
    vec4 fold = noise(vec2(along * 0.33 + t, seed + 0.3)), ray = noise(vec2(along * 1.9 - t * 2.0, seed * 1.7 + t));
    float low = edge + (sway.r - 0.5) * 0.16 + (fold.g - 0.5) * 0.035;
    float x = (up - low) / (tall * (0.45 + 1.1 * fold.r));
    float light = (0.25 + 1.5 * smoothstep(0.38, 0.66, fold.r)) * (0.5 + ray.r) * smoothstep(0.3, 0.55, noise(vec2(at * 0.09 + seed * 2.3, t * 0.4)).r);
    float body = smoothstep(-0.05, 0.1, x) * (exp(-max(x, 0.0) * 1.7) + 0.5 * exp(-max(x, 0.0) * 7.0));
    return mix(${rgb(S.colors[0])}, ${rgb(S.colors[1])}, smoothstep(0.15, 1.3, x)) * light * body;
  }`;

const SKY = /* glsl */ `
  float at = aside(r), up = r.y;
  c += vec3(0.8, 0.9, 1.0) * stars(r, ${n(S.stars)}) * smoothstep(0.02, 0.12, up);
  c += ${n(S.bright)} * (${S.curtains.map(([edge, tall, fine, k], i) => `${n(k)} * curtain(at, up, ${n(edge)}, ${n(tall)}, ${n(fine)}, ${n(i * 0.37 + 0.11)})`).join(' + ')});`;

/** Mountains in the snow around the arena, lit by the moon and the sky. */
export function aurora(kit: Kit): void {
  kit.sky(SKY, CURTAINS);
  const { from, to, high, pass, wide, ground } = S.land;
  const mountains = kit.solid({
    color: S.snow,
    extra: 'float rough(vec2 p) { return noise(p * 0.0043).a * 0.7 + noise(p * 0.017 + 0.3).a * 0.3; }',
    paint: /* glsl */ `
      float e = 2.5 + far * 0.004, h = rough(P.xz);
      vec2 slope = vec2(rough(P.xz + vec2(e, 0.0)) - h, rough(P.xz + vec2(0.0, e)) - h) / e;
      N = normalize(N - vec3(slope.x, 0.0, slope.y) * ${n(S.rough)} * smoothstep(-2.0, 12.0, P.y));
      // snow does not stay on steep slopes
      c = mix(c, ${rgb(S.rock)}, smoothstep(0.82, 0.6, vN.y / length(vN) + (h - 0.45) * 0.7) * smoothstep(0.0, 14.0, P.y));`,
    light: /* glsl */ `
      vec3 R = vec3(-uFront.y, 0.0, uFront.x), moon = normalize(vec3(uFront.x, 0.0, uFront.y) * ${n(S.moon.ahead)} + R * ${n(S.moon.right)} + vec3(0.0, ${n(S.moon.up)}, 0.0));
      light = ${rgb(S.moon.color, S.moon.bright)} * max(0.0, dot(N, moon)) + ${rgb('#7ea3c8', 0.1)} * (0.6 + 0.4 * N.y) + ${rgb(S.colors[0], 0.22)} * max(0.0, N.y);`,
  });
  kit.room.add(land(mountains, 104, to, 360, 80, (a, r, x, z) => {
    const rise = Math.min(1, Math.max(0, (r - from) / 420)) ** 1.25;
    const open = pass + (1 - pass) * Math.min(1, (Math.abs(a) / ((wide * Math.PI) / 180)) ** 2);
    return ground + rise * high * open * (0.05 + 1.3 * ridges(x / 270 + 3.7, z / 270 + 1.3, 5, 6) ** 1.35) + 1.4 * hills(x / 23, z / 23, 9) * Math.min(1, (r - 104) / 60);
  }));
}
