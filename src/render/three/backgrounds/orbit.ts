import { STARS, n, rgb, type Kit } from './kit';
import { ORBIT as S } from './style';

const rad = (degrees: number): string => n((degrees * Math.PI) / 180);
const { planet: P, moon: M } = S;

/** Everything is worked out for a planet one unit away from the eye. */
const SKY = /* glsl */ `
  const vec3 U = vec3(0.0, 1.0, 0.0);
  const float SIZE = ${rad(P.size)};
  vec3 to = normalize((F * cos(${rad(P.aside)}) + R * sin(${rad(P.aside)})) * cos(${rad(P.up)}) + U * sin(${rad(P.up)}));
  vec3 sun = normalize(R * ${n(S.sun[0])} + U * ${n(S.sun[1])} + F * ${n(S.sun[2])});

  float along = dot(r, to), beyond = acos(clamp(along, -1.0, 1.0)) - SIZE, px = length(vec2(dFdx(beyond), dFdy(beyond)));
  float disc = clamp(0.5 - beyond / px, 0.0, 1.0);
  float near = along - sqrt(max(along * along - cos(SIZE) * cos(SIZE), 0.0)); // how far it is to its surface

  // the night: stars, and a band of faint light like the Milky Way
  float band = dot(r, normalize(R * 0.55 + U * 0.75 - F * 0.36));
  c += ${rgb(S.band)} * exp(-band * band / 0.02) * noise(vec2(aside(r), r.y) * 0.9).r * 0.8;
  c += vec3(0.85, 0.92, 1.0) * stars(r, ${n(S.stars)});

  // the planet
  vec3 N = normalize(r * near - to);
  float day = smoothstep(-0.16, 0.42, dot(N, sun));
  vec3 axis = normalize(R + U * 0.28);
  vec2 map = vec2(dot(N, axis) * 0.62, atan(dot(N, F), dot(N, U)) * 0.34 + uTime * ${n(P.turn)});
  vec2 bend = noise(map * 1.1).rg;
  float land = smoothstep(0.49, 0.55, noise(map * 0.9 + 0.31).g), cloud = smoothstep(0.44, 0.72, noise(map * vec2(1.3, 2.1) + bend * 0.5).r);
  vec3 ground = mix(${rgb(P.sea)}, ${rgb(P.land)} * (0.7 + 0.6 * bend.x), land);
  ground = mix(ground, ${rgb(P.cloud)}, cloud * 0.55);
  float thin = pow(1.0 - clamp(dot(N, -r), 0.0, 1.0), 3.0); // air seen from the side
  ground = ground * (0.012 + day) + ${rgb(P.air)} * thin * (0.02 + 0.6 * day);
  // the air over its edge
  vec3 rim = normalize(r - to * along);
  float lit = smoothstep(-0.35, 0.75, dot(rim, sun));
  c += ${rgb(P.air)} * lit * lit * (0.5 * exp(-max(beyond, 0.0) / 0.0045) + 0.1 * exp(-max(beyond, 0.0) / 0.03)) * (1.0 - disc);
  c = mix(c, ground, disc);

  // its moon. The same light would only reach its back, so it gets some from the side
  vec3 there = normalize((F * cos(${rad(M.aside)}) + R * sin(${rad(M.aside)})) * cos(${rad(M.up)}) + U * sin(${rad(M.up)}));
  float past = dot(r, there), over = acos(clamp(past, -1.0, 1.0)) - ${rad(M.size)}, dot_ = length(vec2(dFdx(over), dFdy(over)));
  vec3 M = normalize(r * (past - sqrt(max(past * past - ${n(Math.cos((M.size * Math.PI) / 180) ** 2)}, 0.0))) - there);
  vec3 dust = ${rgb(M.color)} * (0.65 + 0.7 * noise(M.xy * 0.4 + 0.2).r) * (0.02 + max(0.0, dot(M, normalize(sun - F * 0.8))));
  c = mix(c, dust, clamp(0.5 - over / dot_, 0.0, 1.0));`;

/** Space, with a planet behind the armies. */
export function orbit(kit: Kit): void {
  kit.sky(SKY, STARS);
}
