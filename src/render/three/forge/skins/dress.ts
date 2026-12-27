import {
  Color, DataArrayTexture, DataTexture, FloatType, LinearFilter, LinearMipmapLinearFilter, NearestFilter, NoColorSpace, RGBAFormat, RepeatWrapping, UnsignedByteType, type IUniform,
} from 'three';
import { forgeUrl } from '../files';
import { FORGE_UNITS } from '../units/style';
import { CALM, FINISHES, FINISH_ROWS, LANES, LEAN, PATTERNS, QUIET, type Finish, type Print, type Surface } from './finishes';

/** Everything the graphics card needs to paint skins, shared by all unit materials. */

const TEXELS = 8;
/** Side of one pattern in patterns.webp, in pixels. */
const SIZE = 256;

const linear = (hex: string): [number, number, number] => {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
};

function finishRow(f: Finish): number[] {
  const surface = (s: Surface) => [...linear(s.color), s.rough];
  const print = (p: Print | undefined) => (p ? [PATTERNS.indexOf(p.pattern), (p.straight ? -1 : 1) / p.size, p.shade ?? 0, p.line ?? 0] : [-1, 1, 0, 0]);
  const inlay = f.inlay ?? f.trim;
  return [
    ...surface(f.plate), ...surface(f.trim), ...surface(f.cloth), ...surface(inlay),
    f.plate.metal, f.trim.metal, f.cloth.metal, inlay.metal,
    ...print(f.onPaint), ...print(f.onPlate),
    f.coat.rough, f.coat.metal, f.onPaint?.cut ?? 0, f.onPlate?.cut ?? 0,
  ];
}

function finishTable(): DataTexture {
  const rows = [new Array(TEXELS * 4).fill(0), ...FINISH_ROWS.map((n) => finishRow(FINISHES[n]))];
  const t = new DataTexture(new Float32Array(rows.flat()), TEXELS, rows.length, RGBAFormat, FloatType);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}

/** A flat gray pattern until the real ones are here. */
const EMPTY = () => new DataArrayTexture(new Uint8Array(PATTERNS.length * 4).map((_, i) => (i % 4 === 3 ? 0 : 128)), 1, 1, PATTERNS.length);

const uniforms: Record<'uFinish' | 'uPattern' | 'uCalm', IUniform> = { uFinish: { value: null }, uPattern: { value: null }, uCalm: { value: 0 } };

/** Call once per frame with the zoom, in screen pixels per world unit. */
export function calmSkins(zoom: number): void {
  uniforms.uCalm.value = CALM.amount * Math.max(0, Math.min(1, (CALM.from - zoom) / (CALM.from - CALM.to)));
}

/** Uniforms every material that wears skins shares. */
export function dressUniforms(): typeof uniforms {
  if (!uniforms.uFinish.value) {
    uniforms.uFinish.value = finishTable();
    const t = (uniforms.uPattern.value = EMPTY());
    t.needsUpdate = true;
  }
  return uniforms;
}

let loading: Promise<void> | null = null;

/** Downloads the patterns. Only needed once somebody wears a skin. */
export function loadPatterns(): Promise<void> {
  loading ??= fetchPatterns().catch((err) => {
    loading = null; // try again next time
    throw err;
  });
  return loading;
}

async function fetchPatterns(): Promise<void> {
  const img = new Image();
  img.src = forgeUrl('skins/patterns.webp');
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const from = g.getImageData(0, 0, c.width, c.height).data;
  const layers = c.height / SIZE;
  const last = SIZE - 1;
  // red and green: how the surface tilts there, from the height. blue: light and dark. alpha: the inlaid line.
  const to = new Uint8Array(layers * SIZE * SIZE * 4);
  let o = 0;
  for (let y = 0; y < c.height; y++) {
    const top = y - (y & last);
    const row = y * c.width;
    const above = (top + ((y - 1) & last)) * c.width + SIZE;
    const below = (top + ((y + 1) & last)) * c.width + SIZE;
    for (let x = 0; x < SIZE; x++) {
      to[o++] = 128 + from[(row + SIZE + ((x - 1) & last)) * 4] - from[(row + SIZE + ((x + 1) & last)) * 4];
      to[o++] = 128 + from[(above + x) * 4] - from[(below + x) * 4];
      to[o++] = from[(row + x) * 4];
      to[o++] = from[(row + SIZE * 2 + x) * 4];
    }
  }
  const t = new DataArrayTexture(to, SIZE, SIZE, layers);
  t.format = RGBAFormat;
  t.type = UnsignedByteType;
  t.colorSpace = NoColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  dressUniforms().uPattern.value.dispose();
  uniforms.uPattern.value = t;
}

/** What a model's baked maps hold, so its materials can be told apart and repainted. Measured from the files. */
interface Baked {
  /** Where joints turn into bare plate: by metalness and by light. */
  plateMetal: readonly [number, number];
  plateLight: readonly [number, number];
  /** Light from which something that is not metal is trim. */
  trimLight: readonly [number, number];
  /** Average light and roughness of plate, trim, cloth and paint. */
  light: readonly [number, number, number, number];
  rough: readonly [number, number, number, number];
  /** How wide `straight` lines are. */
  lanes: number;
}

const SOLDIER: Baked = { plateMetal: [0.1, 0.24], plateLight: [-2, -1], trimLight: [0.26, 0.44], light: [0.205, 0.45, 0.057, 0.48], rough: [0.4, 0.55, 0.8, 0.62], lanes: 1 };
/** Its plates are painted dark grey, with bare steel only at the edges, and its running gear is darker still. */
const HOWITZER: Baked = { plateMetal: [0.03, 0.08], plateLight: [0.05, 0.085], trimLight: [0.2, 0.34], light: [0.112, 0.45, 0.037, 0.322], rough: [0.55, 0.52, 0.7, 0.51], lanes: LANES };

/** `vSkin` is a row of the finish table, `vBind` the point on the unit in its rest pose. */
export const DRESS_VERTEX = /* glsl */ `
  attribute float iSkin;
  flat varying float vSkin;
  varying vec3 vBind;`;

const vec = (v: readonly number[]) => `vec${v.length}(${v.map((x) => x.toFixed(3)).join(', ')})`;

/**
 * dress() turns the baked standard look of one point into the look of a skin. Which material a point is made of is
 * read from the baked maps, so every light, scratch and shadow painted into them stays.
 * bumpNormal() tilts a normal by a bump map; the models need no tangents, because it reads them off the screen.
 * The material has to declare `uQuiet` and the functions of `CALM` in units/style.ts before this.
 */
const dressFragment = (b: Baked) => /* glsl */ `
  precision highp sampler2DArray;
  uniform sampler2D uFinish;
  uniform sampler2DArray uPattern;
  uniform float uCalm;
  flat varying float vSkin;
  varying vec3 vBind;
  /** One point of a unit: the color of everything that is not paint, and how much of it is paint. */
  struct Coat { vec3 bare; float paint; float shade; float rough; float metal; vec2 tilt; vec2 at; };
  const vec4 BAKED_LIGHT = ${vec(b.light)}; // plate, trim, cloth, paint
  const vec4 BAKED_ROUGH = ${vec(b.rough)};
  vec3 bumpNormal(vec3 n, vec3 p, vec2 uv, vec2 t) {
    vec3 dp1 = dFdx(p), dp2 = dFdy(p);
    vec2 du1 = dFdx(uv), du2 = dFdy(uv);
    vec3 q1 = cross(dp2, n), q0 = cross(n, dp1);
    vec3 T = q1 * du1.x + q0 * du2.x;
    vec3 B = q1 * du1.y + q0 * du2.y;
    float d = max(dot(T, T), dot(B, B));
    if (d == 0.0) return n;
    float s = inversesqrt(d);
    return normalize(T * s * t.x - B * s * t.y + n * sqrt(max(0.0, 1.0 - dot(t, t))));
  }
  vec4 finish(int texel) { return texelFetch(uFinish, ivec2(texel, int(vSkin + 0.5)), 0); }
  /** Lays a pattern on the side of the unit that this point faces: seen from above it runs forward, from the front upward. */
  vec4 print(vec4 p, vec3 dx, vec3 dy, out vec2 at) {
    vec3 n = abs(cross(dx, dy)) * vec3(${LEAN.toFixed(3)}, ${(LEAN * LEAN).toFixed(3)}, 1.0);
    vec2 ax, ay;
    if (n.y > max(n.x, n.z) || (p.y < 0.0 && n.z >= n.x)) { at = vBind.xz; ax = dx.xz; ay = dy.xz; }
    else if (n.x > n.z) { at = vBind.yz; ax = dx.yz; ay = dy.yz; }
    else { at = vBind.xy; ax = dx.xy; ay = dy.xy; }
    float scale = p.y < 0.0 ? -p.y / ${b.lanes.toFixed(1)} : p.y;
    at = at * scale + 0.5;
    return textureGrad(uPattern, vec3(at, p.x), ax * scale, ay * scale);
  }
  /** team is the color of the paint, up whether this point faces up, turret whether it is on the turret of a Howitzer. */
  void dress(inout Coat c, vec3 baked, vec3 team, float up, float turret, vec3 dx, vec3 dy) {
    Coat plain = c;
    float light = lightOf(baked);
    float bare = 1.0 - c.paint;
    float plate = smoothstep(${b.plateMetal[0].toFixed(3)}, ${b.plateMetal[1].toFixed(3)}, c.metal) * smoothstep(${b.plateLight[0].toFixed(3)}, ${b.plateLight[1].toFixed(3)}, light) * bare;
    float trim = smoothstep(${b.trimLight[0].toFixed(3)}, ${b.trimLight[1].toFixed(3)}, light) * (bare - plate);
    float cloth = bare - plate - trim;
    vec4 made = vec4(plate, trim, cloth, c.paint);
    vec4 fp = finish(0), ft = finish(1), fc = finish(2), metal = finish(4), coat = finish(7);
    // the new color keeps the light and dark of the baked one, which is divided by that material's average
    c.bare = light * (fp.rgb * (plate / BAKED_LIGHT.x) + ft.rgb * (trim / BAKED_LIGHT.y) + fc.rgb * (cloth / BAKED_LIGHT.z));
    float grain = (c.rough - dot(made, BAKED_ROUGH)) * 0.6;
    c.rough = coat.x * c.paint + fp.a * plate + ft.a * trim + fc.a * cloth + grain;
    c.metal = coat.y * c.paint + metal.x * plate + metal.y * trim + metal.z * cloth;
    bool painted = c.paint > 0.5;
    vec4 what = finish(painted ? 5 : 6);
    float covers = painted ? c.paint : plate;
    if (what.x >= 0.0 && covers > 0.01) {
      vec4 p = print(what, dx, dy, c.at);
      float shade = 1.0 + (p.b * 2.0 - 1.0) * what.z * covers;
      if (painted) c.shade = shade;
      else c.bare *= shade;
      c.tilt = (p.rg * 2.0 - 1.0) * (painted ? coat.z : coat.w) * covers * mix(1.0, ${FORGE_UNITS.calm.relief.toFixed(3)}, uQuiet);
      float line = p.a * what.w * covers * (painted ? mix(1.0, ${QUIET.lines.toFixed(3)}, uQuiet) : 1.0);
      vec4 fi = finish(3);
      c.bare = mix(c.bare, fi.rgb * mix(1.0, light / (painted ? BAKED_LIGHT.w : BAKED_LIGHT.x), 0.6), line);
      c.rough = mix(c.rough, fi.a, line);
      c.metal = mix(c.metal, metal.w, line);
      c.paint *= 1.0 - line;
    }
    float glare = lightOf(c.bare);
    float cover = up * max(${QUIET.cover.toFixed(3)} * max(0.0, 1.0 - glare / ${QUIET.dark.toFixed(3)}), turret * ${QUIET.howitzer.turret.toFixed(3)});
    c.bare = calmed(c.bare, c.bare / (1.0 + ${QUIET.dim.toFixed(3)} * glare), team * (1.0 - c.paint), cover, uQuiet);
    c.bare = mix(c.bare, plain.bare, uCalm);
    c.paint = mix(c.paint, plain.paint, uCalm);
    c.rough = mix(c.rough, plain.rough, uCalm);
    c.metal = mix(c.metal, plain.metal, uCalm);
  }`;

export const DRESS_SOLDIER = dressFragment(SOLDIER);
export const DRESS_HOWITZER = dressFragment(HOWITZER);
