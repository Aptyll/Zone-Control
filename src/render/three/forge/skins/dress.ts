import {
  Color, DataArrayTexture, DataTexture, FloatType, LinearFilter, LinearMipmapLinearFilter, NearestFilter, NoColorSpace, RGBAFormat, RepeatWrapping, UnsignedByteType, type IUniform,
} from 'three';
import { forgeUrl } from '../files';
import { FINISHES, FINISH_ROWS, PATTERNS, type Finish, type Print, type Surface } from './finishes';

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
  const print = (p: Print | undefined) => (p ? [PATTERNS.indexOf(p.pattern), 1 / p.size, p.shade ?? 0, p.line ?? 0] : [-1, 1, 0, 0]);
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

const uniforms: Record<'uFinish' | 'uPattern', IUniform> = { uFinish: { value: null }, uPattern: { value: null } };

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
  const at = (layer: number, square: number, x: number, y: number) => from[((layer * SIZE + (y & (SIZE - 1))) * c.width + square * SIZE + (x & (SIZE - 1))) * 4];
  // red and green: how the surface tilts there, from the height. blue: light and dark. alpha: the inlaid line.
  const to = new Uint8Array(layers * SIZE * SIZE * 4);
  let o = 0;
  for (let l = 0; l < layers; l++) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        to[o++] = 128 + (at(l, 1, x - 1, y) - at(l, 1, x + 1, y));
        to[o++] = 128 + (at(l, 1, x, y - 1) - at(l, 1, x, y + 1));
        to[o++] = at(l, 0, x, y);
        to[o++] = at(l, 2, x, y);
      }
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

/** `vSkin` is a row of the finish table, `vBind` the point on the unit in its rest pose. */
export const DRESS_VERTEX = /* glsl */ `
  attribute float iSkin;
  flat varying float vSkin;
  varying vec3 vBind;`;

/**
 * dress() turns the baked standard look of one point into the look of a skin. Which material a point is made of is
 * read from the baked maps, so every light, scratch and shadow painted into them stays.
 */
export const DRESS_FRAGMENT = /* glsl */ `
  precision highp sampler2DArray;
  uniform sampler2D uFinish;
  uniform sampler2DArray uPattern;
  flat varying float vSkin;
  varying vec3 vBind;
  /** One point of a unit: the color of everything that is not paint, and how much of it is paint. */
  struct Coat { vec3 bare; float paint; float shade; float rough; float metal; vec2 tilt; vec2 at; };
  vec4 finish(int texel) { return texelFetch(uFinish, ivec2(texel, int(vSkin + 0.5)), 0); }
  /** Lays a pattern on the side of the unit that this point faces: seen from above it runs forward, from the front upward. */
  vec4 print(vec4 p, vec3 dx, vec3 dy, out vec2 at) {
    vec3 n = abs(cross(dx, dy));
    vec2 ax, ay;
    if (n.y > max(n.x, n.z)) { at = vBind.xz; ax = dx.xz; ay = dy.xz; }
    else if (n.x > n.z) { at = vBind.yz; ax = dx.yz; ay = dy.yz; }
    else { at = vBind.xy; ax = dx.xy; ay = dy.xy; }
    at = at * p.y + 0.5;
    return textureGrad(uPattern, vec3(at, p.x), ax * p.y, ay * p.y);
  }
  void dress(inout Coat c, vec3 baked, vec3 dx, vec3 dy) {
    float light = dot(baked, vec3(0.3, 0.55, 0.15));
    float bare = 1.0 - c.paint;
    float plate = smoothstep(0.10, 0.24, c.metal) * bare;
    float trim = smoothstep(0.26, 0.44, light) * (bare - plate);
    float cloth = bare - plate - trim;
    vec4 fp = finish(0), ft = finish(1), fc = finish(2), metal = finish(4), coat = finish(7);
    // the new color keeps the light and dark of the baked one, which is divided by that material's average
    c.bare = light * (fp.rgb * (plate / 0.205) + ft.rgb * (trim / 0.45) + fc.rgb * (cloth / 0.057));
    float grain = (c.rough - (0.62 * c.paint + 0.40 * plate + 0.55 * trim + 0.80 * cloth)) * 0.6;
    c.rough = coat.x * c.paint + fp.a * plate + ft.a * trim + fc.a * cloth + grain;
    c.metal = coat.y * c.paint + metal.x * plate + metal.y * trim + metal.z * cloth;
    bool painted = c.paint > 0.5;
    vec4 what = finish(painted ? 5 : 6);
    float covers = painted ? c.paint : plate;
    if (what.x < 0.0 || covers < 0.01) return;
    vec4 p = print(what, dx, dy, c.at);
    float shade = 1.0 + (p.b * 2.0 - 1.0) * what.z * covers;
    if (painted) c.shade = shade;
    else c.bare *= shade;
    c.tilt = (p.rg * 2.0 - 1.0) * (painted ? coat.z : coat.w) * covers;
    float line = p.a * what.w * covers;
    vec4 fi = finish(3);
    c.bare = mix(c.bare, fi.rgb * mix(1.0, light / (painted ? 0.48 : 0.205), 0.6), line);
    c.rough = mix(c.rough, fi.a, line);
    c.metal = mix(c.metal, metal.w, line);
    c.paint *= 1.0 - line;
  }`;
