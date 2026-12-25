import { Vector3 } from 'three';
import { Shape, n, rgb, type Kit } from './kit';
import { STORM as S } from './style';

const rad = (degrees: number): string => n((degrees * Math.PI) / 180);

/** Two layers of heavy clouds: a ragged low one before a high one that catches the light from the horizon. */
const CLOUDS = /* glsl */ `
  float cloud(vec2 p, float o) {
    vec2 bend = noise(p * 0.15 + o * 0.37 - uTime * ${n(S.churn)}).rg;
    return noise((p + bend * 1.9) * 0.25 + o).r;
  }
  /** How thick the clouds are there, and how much of the light from the front reaches their side. */
  vec2 layer(vec2 p, float o, float cover, float to) {
    float a = cloud(p, o), b = cloud(p + uFront * to, o);
    return vec2(smoothstep(cover - ${n(S.soft)}, cover + ${n(S.soft)}, a), clamp(0.5 + (a - b) * 4.0, 0.0, 1.6));
  }`;

const SKY = /* glsl */ `
  float up = max(r.y, 0.0), off = aside(r);
  vec2 wind = vec2(${S.wind.map(n).join(', ')}) * uTime;
  vec2 high = layer(r.xz / (up + 0.045) * ${n(0.42 * S.size)} + wind + 4.0, 0.0, ${n(S.cover)}, 0.35);
  vec2 low = layer(r.xz / (up + 0.09) * ${n(0.8 * S.size)} + wind * 1.7 + 8.0, 9.0, ${n(S.cover - 0.02)}, 0.25);
  vec3 gap = haze(normalize(vec3(r.x, 0.004, r.z)));
  vec3 far = mix(c * 1.35, mix(${rgb(S.air.above)}, gap, 0.16 + 0.5 * high.y * exp(-up / 0.085)), high.x);
  vec3 near = mix(${rgb(S.air.above, 0.7)}, gap, 0.05 + 0.3 * low.y * exp(-up / 0.06));
  // lightning far away: only the clouds before it show it
  float beat = uTime / ${n(S.flash.every)}, turn = floor(beat), s = fract(beat) * ${n(S.flash.every)};
  float side = (hash(vec2(turn, 3.0)) * 2.0 - 1.0) * ${rad(S.flash.wide)};
  float which = off - side;
  float flash = exp(-s * 7.0) + 0.7 * step(0.22, s) * exp(-(s - 0.22) * 5.0);
  far += ${rgb(S.flash.color, S.flash.strength)} * flash * exp(-which * which / (${rad(S.flash.size)} * ${rad(S.flash.size)}) - up / 0.07) * (0.25 + 0.75 * high.y) * (1.0 - 0.6 * high.x);
  c = mix(c, mix(far, near, low.x * 0.85), smoothstep(0.0, 0.028, up));`;

export function storm(kit: Kit): void {
  kit.sky(SKY, CLOUDS);
  const sea = new Shape();
  const far = 3000;
  const at = (x: number, z: number) => new Vector3(x * far, S.sea.level, z * far);
  sea.quad([at(-1, 1), at(1, 1), at(1, -1), at(-1, -1)], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  kit.ground.add(sea.mesh(kit.solid({
    color: S.sea.color,
    // small waves far apart in size, that throw back what is over the horizon
    paint: /* glsl */ `
      vec2 a = noise(P.xz * 0.011 + uTime * vec2(0.004, 0.003)).rg + noise(P.zx * 0.041 - uTime * vec2(0.009, 0.006)).rg - 1.0;
      N = normalize(vec3(a.x * ${n(S.sea.waves * 8)} * exp(-far / 220.0), 1.0, a.y * ${n(S.sea.waves * 8)} * exp(-far / 220.0)));
      vec3 back = reflect(ray, N);
      back.y = abs(back.y) + 0.004;
      float shine = 0.03 + 0.97 * pow(1.0 - clamp(dot(-ray, N), 0.0, 1.0), 5.0);
      glow += haze(normalize(back)) * shine;`,
    light: '',
  })));
}
