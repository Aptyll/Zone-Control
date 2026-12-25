import {
  AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, FrontSide, Group, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Points, ShaderMaterial, ShapeUtils,
  Vector2, Vector3, type IUniform, type Object3D, type Texture,
} from 'three';
import { MAP } from '../../../config';
import { OUTLINE } from '../arena/floor';
import { PLACE } from './style';

/** The middle of the board, in world units. */
export const MID = MAP.size / 2;

/** What the air looks like: haze along the horizon, darkness above it, and a lighter part of the haze behind the armies, so that they stand out. */
export interface Air {
  horizon: string;
  above: string;
  below: string;
  /** The height, as the sine of the angle above the horizon, at which the haze has lost two thirds of its light. */
  thins: number;
  /** How much the haze swallows per world unit, and the height over the board at which it is down to a third of that. */
  density: number;
  tall: number;
  /** The lighter part: how wide in degrees to each side, and how high like `thins`. */
  glow: { color: string; wide: number; high: number };
}

/**
 * How the light of a place falls on the board and on everybody who stands there: what the arena's lamp and the light
 * from all around are multiplied with, each a color and how strong it is.
 */
export interface Light {
  lamp: readonly [color: string, power: number];
  air: readonly [color: string, power: number];
}

/** A number and a color as they stand in a shader. */
export const n = (v: number): string => v.toFixed(5);
export const rgb = (hex: string, k = 1): string => {
  const c = new Color(hex);
  return `vec3(${n(c.r * k)}, ${n(c.g * k)}, ${n(c.b * k)})`;
};

/** Numbers without a pattern, the same ones every time. */
export function dice(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** A place at `angle` from north to west around the middle, `aside` to the right as seen from there. */
export function around(angle: number, r: number, y: number, aside = 0): Vector3 {
  const [s, c] = [Math.sin(angle), Math.cos(angle)];
  return new Vector3(-s * r + c * aside, y, -c * r - s * aside);
}

/** Things every shader here can use, and those that only make sense for pixels. */
const COMMON = /* glsl */ `
  uniform vec2 uFront;
  uniform float uTime, uShown;
  uniform sampler2D uNoise;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  /** Four kinds of noise around 0.5 that repeat after 1: two of clouds, heaps like those of summer clouds, and ridges. */
  vec4 noise(vec2 p) { return texture2D(uNoise, p); }`;

const PIXELS = /* glsl */ `
  uniform float uPixel;
  /** Dark, soft colors show steps without a little grain. */
  vec3 grain(vec3 c) { return c + (hash(gl_FragCoord.xy * 0.731) + hash(gl_FragCoord.yx * 1.317 + 5.0) - 1.0) / 255.0; }
  /** How much of a pixel a line of half width w covers at distance d. Thinner than a pixel it dims instead of flickering. */
  float line(float d, float w, float px) { return clamp((w - abs(d)) / (px * 1.2) + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / (px * 1.2)); }
  float below(float a, float b, float px) { return clamp((b - a) / px + 0.5, 0.0, 1.0); }
  float repeat(float x, float p) { return (fract(x / p + 0.5) - 0.5) * p; }`;

const END = /* glsl */ `
  gl_FragColor.rgb *= uShown;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = grain(gl_FragColor.rgb);`;

/** Stars for a clear night. `k` is how bright the brightest are. */
export const STARS = /* glsl */ `
  float stars(vec3 r, float k) {
    vec2 at = vec2(aside(r), asin(r.y));
    float sum = 0.0;
    for (int i = 0; i < 2; i++) {
      vec2 g = at * (i == 0 ? 34.0 : 71.0) + float(i) * 19.0, cell = floor(g), f = fract(g) - 0.5;
      vec2 o = (vec2(hash(cell + 7.1), hash(cell + 13.7)) - 0.5) * 0.7;
      float px = length(fwidth(at)) * (i == 0 ? 34.0 : 71.0) * 0.7071, d = length(f - o) / px;
      sum += pow(hash(cell), 14.0) * exp(-d * d * 0.9) * (i == 0 ? 1.0 : 0.55);
    }
    return sum * k;
  }`;

/** What one sees when nothing stands in the way. r points away from the eye. */
const haze = (a: Air): string => /* glsl */ `
  /** Angle from the front to a direction, in radians and to the right. */
  float aside(vec3 r) { return atan(dot(r.xz, vec2(-uFront.y, uFront.x)), dot(r.xz, uFront) + 1e-6); }
  vec3 haze(vec3 r) {
    float up = max(r.y, 0.0), off = aside(r) / ${n((a.glow.wide * Math.PI) / 180)};
    vec3 c = mix(${rgb(a.above)}, ${rgb(a.horizon)}, exp(-up / ${n(a.thins)})) + ${rgb(a.glow.color)} * exp(-off * off - up / ${n(a.glow.high)});
    return mix(c, ${rgb(a.below)}, smoothstep(0.0, 0.12, -r.y));
  }`;

export interface Paint {
  /** Changes c, the color of the surface before light, and adds to glow, the light it gives off. P is the place in the world, N points out of the surface, q is the place on it and fw the size of a pixel there. vKind, vTone and vSide are what the shape says. */
  paint?: string;
  /** Color of the surface where nothing else is said. */
  color: string;
  /** Turns light into what falls on P. As it stands, it is what the arena in the middle throws on everything around it. */
  light?: string;
  /** More functions and uniforms. */
  extra?: string;
  uniforms?: Record<string, IUniform>;
  /** Moves the vertices: changes at, the place in the world, and out, the direction out of the surface. */
  move?: string;
  attributes?: string;
  /** Shapes that are open show both sides. */
  open?: boolean;
}

const ARENA_LIGHT = /* glsl */ `
  vec3 stage = vec3(${n(MID)}, 55.0, ${n(MID)}) - P;
  float away = dot(stage, stage);
  light = vec3(0.19 + 0.06 * N.y + max(0.0, dot(N, stage) / sqrt(away) * 0.8 + 0.2) * 60000.0 / (60000.0 + away));`;

/**
 * The parts one background is made of, and what they share: the air, the clock and the direction of the front, where
 * the background has its best side. It is what the camera looks at first.
 */
export class Kit {
  /** Turns its north to the front. */
  readonly room = new Group();
  /** Stays in line with the tiles of the board. */
  readonly ground = new Group();
  readonly uniforms = {
    uFront: { value: new Vector2(0, -1) },
    uTime: { value: 0 },
    uShown: { value: 1 },
    uNoise: { value: null as Texture | null },
    /** Height of the picture and size of a point of the screen, in pixels. */
    uTall: { value: 1080 },
    uPixel: { value: 1 },
  };
  private readonly haze: string;

  constructor(readonly air: Air, noise: Texture) {
    this.haze = haze(air);
    this.uniforms.uNoise.value = noise;
    this.room.position.set(MID, 0, MID);
    this.ground.position.set(MID, 0, MID);
    this.ground.add(rim(this));
  }

  /** What is behind everything. `code` changes c for the direction r. The front is F, to the right of it is R. */
  sky(code = '', extra = '', uniforms: Record<string, IUniform> = {}): void {
    const mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      depthWrite: false,
      uniforms: { ...this.uniforms, ...uniforms },
      vertexShader: /* glsl */ `
        varying vec3 vRay;
        void main() {
          gl_Position = vec4(position.xy, 1.0, 1.0);
          vec4 far = inverse(projectionMatrix) * gl_Position;
          vRay = transpose(mat3(viewMatrix)) * far.xyz;
        }`,
      fragmentShader: /* glsl */ `
        ${COMMON}
        ${PIXELS}
        ${this.haze}
        varying vec3 vRay;
        ${extra}
        void main() {
          vec3 r = normalize(vRay), c = haze(r), F = vec3(uFront.x, 0.0, uFront.y), R = vec3(-uFront.y, 0.0, uFront.x);
          { ${code} }
          gl_FragColor = vec4(c, 1.0);
          ${END}
        }`,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 11; // last of the solid things, so it only costs what is left of the window
    this.ground.add(mesh);
  }

  /** What solid things are painted with. */
  solid({ paint = '', color, light = ARENA_LIGHT, extra = '', uniforms = {}, move = '', attributes = '', open = false }: Paint): ShaderMaterial {
    return new ShaderMaterial({
      side: open ? DoubleSide : FrontSide,
      uniforms: { ...this.uniforms, ...uniforms },
      vertexShader: /* glsl */ `
        attribute float tone, kind, side;
        varying vec3 vP, vN;
        varying vec2 vQ;
        flat varying float vTone, vSide;
        flat varying int vKind;
        ${move ? `${COMMON}\n${this.haze}\n${extra}` : ''}
        ${attributes}
        void main() {
          mat4 place = modelMatrix;
          vTone = tone;
          vSide = side;
          #ifdef USE_INSTANCING
            place = modelMatrix * instanceMatrix;
            vSide += float(gl_InstanceID);
          #endif
          vec3 at = (place * vec4(position, 1.0)).xyz, out_ = mat3(place) * normal;
          vQ = uv;
          vKind = int(kind + 0.5);
          { ${move} }
          vP = at;
          vN = out_;
          gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${COMMON}
        ${PIXELS}
        ${this.haze}
        varying vec3 vP, vN;
        varying vec2 vQ;
        flat varying float vTone, vSide;
        flat varying int vKind;
        ${extra}
        void main() {
          vec3 P = vP, N = normalize(gl_FrontFacing ? vN : -vN), ray = P - cameraPosition;
          float far = length(ray), thick = 1.0;
          ray /= far;
          vec2 q = vQ, fw = max(fwidth(vQ), vec2(1e-4));
          vec3 c = ${rgb(color)} * vTone, glow = vec3(0.0), light = vec3(1.0);
          { ${paint} }
          { ${light} }
          // the haze lies on the ground and thins out above: how much of it is on the way from the eye to here
          float a = max(cameraPosition.y, 0.0) / ${n(this.air.tall)}, b = max(P.y, 0.0) / ${n(this.air.tall)};
          float air = abs(b - a) < 1e-3 ? exp(-a) : (exp(-a) - exp(-b)) / (b - a);
          float lost = 1.0 - exp(-far * air * thick * ${n(this.air.density * 1.08)});
          gl_FragColor = vec4(mix(c * light, haze(ray), lost) + glow * (1.0 - lost * 0.75), 1.0);
          ${END}
        }`,
    });
  }

  /** Light in the haze under each lamp: upright cards that turn to the camera. Each is [place of the lamp, width at the ground]. */
  cones(list: ReadonlyArray<readonly [Vector3, number]>, color: string, ground: number): Mesh {
    const g = new BufferGeometry();
    const corners = [[1, 0], [-1, 0], [-1, 1], [1, 0], [-1, 1], [1, 1]];
    g.setAttribute('position', new Float32BufferAttribute(list.flatMap(([p]) => corners.flatMap(([, up]) => [p.x, ground + (p.y - ground) * up, p.z])), 3));
    g.setAttribute('uv', new Float32BufferAttribute(list.flatMap(([, wide]) => corners.flatMap(([x, up]) => [x * wide, up])), 2));
    g.setAttribute('wide', new Float32BufferAttribute(list.flatMap(([, wide]) => corners.map(() => wide)), 1));
    return this.light(new Mesh(g, new ShaderMaterial({
      ...LIGHT, side: DoubleSide, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute float wide;
        varying vec2 vQ;
        flat varying float vWide;
        void main() {
          vQ = uv;
          vWide = wide;
          vec3 at = (modelMatrix * vec4(position, 1.0)).xyz;
          vec2 to = at.xz - cameraPosition.xz;
          gl_Position = projectionMatrix * viewMatrix * vec4(at + vec3(-to.y, 0.0, to.x) / length(to) * uv.x, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uShown;
        varying vec2 vQ;
        flat varying float vWide;
        void main() {
          float x = abs(vQ.x) / mix(vWide, vWide * 0.1, vQ.y);
          gl_FragColor = vec4(${color} * uShown * exp(-x * x * 5.0) * smoothstep(1.0, 0.7, x) * (0.1 + 0.9 * pow(vQ.y, 1.6)) * smoothstep(0.0, 0.3, vQ.y), 1.0);
          #include <colorspace_fragment>
        }`,
    })), 0.5);
  }

  /** Small lights: [place, size, strength]. Far away they get dimmer and not smaller than a pixel. */
  lamps(list: ReadonlyArray<readonly [Vector3, number, number]>, color: string): Points {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(list.flatMap(([p]) => p.toArray()), 3));
    g.setAttribute('lamp', new Float32BufferAttribute(list.flatMap(([, size, strength]) => [size, strength]), 2));
    return this.light(new Points(g, new ShaderMaterial({
      ...LIGHT, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec2 lamp;
        uniform float uTall, uPixel, uShown;
        varying float vK;
        void main() {
          vec4 e = viewMatrix * modelMatrix * vec4(position, 1.0);
          float size = lamp.x * projectionMatrix[1][1] * uTall * 0.5 / -e.z, shown = max(size, ${n(PLACE.leastLamp)} * uPixel);
          vK = uShown * lamp.y * min(1.0, size * size / (shown * shown)) * exp(-length(e.xyz) * ${n(this.air.density * 0.6)});
          gl_PointSize = shown * 6.0; // the bulb and its shine
          gl_Position = projectionMatrix * e;
        }`,
      fragmentShader: /* glsl */ `
        varying float vK;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 12.0;
          gl_FragColor = vec4(${color} * vK * (smoothstep(1.25, 0.75, d) + 0.1 * pow(max(0.0, 1.0 - d / 6.0), 2.0)), 1.0);
          #include <colorspace_fragment>
        }`,
    })), 0.6);
  }

  /** Broad soft beams that come down at a slant: [place on the ground, width, strength]. `slant` is how far they go aside and up. */
  shafts(list: ReadonlyArray<readonly [Vector3, number, number]>, color: string, slant: readonly [aside: number, up: number], tall = 150): Mesh {
    const g = new BufferGeometry();
    const corners = [[1, 0], [-1, 0], [-1, 1], [1, 0], [-1, 1], [1, 1]];
    g.setAttribute('position', new Float32BufferAttribute(list.flatMap(([p]) => corners.flatMap(() => p.toArray())), 3));
    g.setAttribute('uv', new Float32BufferAttribute(list.flatMap(() => corners.flat()), 2));
    g.setAttribute('beam', new Float32BufferAttribute(list.flatMap(([, wide, strength]) => corners.flatMap(() => [wide, strength])), 2));
    return this.light(new Mesh(g, new ShaderMaterial({
      ...LIGHT, side: DoubleSide, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec2 beam;
        varying vec2 vQ;
        flat varying vec2 vBeam;
        flat varying float vSeed;
        void main() {
          vQ = uv;
          vBeam = beam;
          vSeed = position.x * 0.013;
          vec3 at = (modelMatrix * vec4(position, 1.0)).xyz;
          vec2 to = normalize(at.xz - cameraPosition.xz);
          vec3 right = vec3(-to.y, 0.0, to.x);
          at += (vec3(0.0, ${n(slant[1])}, 0.0) - right * ${n(slant[0])}) * uv.y * ${n(tall)} + right * uv.x * beam.x;
          gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${COMMON}
        varying vec2 vQ;
        flat varying vec2 vBeam;
        flat varying float vSeed;
        void main() {
          float x = abs(vQ.x), thick = noise(vec2(vQ.x * 0.21 + vSeed, vSeed + uTime * 0.0016)).r;
          gl_FragColor = vec4(${color} * uShown * vBeam.y * exp(-x * x * 3.0) * smoothstep(1.0, 0.6, x) * smoothstep(0.3, 0.75, thick) * 1.8 * smoothstep(0.0, 0.16, vQ.y) * (0.45 + 0.55 * vQ.y), 1.0);
          #include <colorspace_fragment>
        }`,
    })), 0.5);
  }

  /** Small things that drift through the air around the camera: dust, snow, sparks. `room` is the space they fill, and `wander` how far each one strays. */
  motes({ count, size, room, drift, color, wander = 0 }: { count: number; size: number; room: readonly [number, number, number]; drift: readonly [number, number, number]; color: string; wander?: number }): Points {
    const roll = dice(count + 7);
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(Array.from({ length: count * 3 }, roll), 3));
    return this.light(new Points(g, new ShaderMaterial({
      ...LIGHT, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        uniform float uTall, uPixel, uShown, uTime;
        varying float vK;
        void main() {
          const vec3 room = vec3(${room.map(n).join(', ')});
          vec3 stray = sin(uTime * (0.3 + position.yzx * 0.4) + position.zxy * 40.0) * ${n(wander)};
          vec3 at = mod(position * room + vec3(${drift.map(n).join(', ')}) * uTime + stray - cameraPosition + room * 0.5, room) - room * 0.5;
          vec3 edge = smoothstep(0.5, 0.38, abs(at) / room); // nobody sees one come or go
          vec4 e = viewMatrix * vec4(cameraPosition + at, 1.0);
          float size = ${n(size)} * (0.6 + 0.8 * position.y) * projectionMatrix[1][1] * uTall * 0.5 / -e.z, shown = max(size, 1.4 * uPixel);
          vK = uShown * edge.x * edge.y * edge.z * min(1.0, size * size / (shown * shown)) * smoothstep(2.0, 6.0, -e.z) * (0.5 + 0.5 * sin(uTime * (0.5 + position.x) + position.z * 60.0));
          gl_PointSize = shown * 2.0;
          gl_Position = projectionMatrix * e;
        }`,
      fragmentShader: /* glsl */ `
        varying float vK;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(${color} * vK * exp(-d * d * 4.0) * smoothstep(1.0, 0.7, d), 1.0);
          #include <colorspace_fragment>
        }`,
    })), 0.7);
  }

  private light<T extends Object3D>(o: T, order: number): T {
    o.frustumCulled = false;
    o.renderOrder = order; // before the shades and lights of the game
    return o;
  }
}

const LIGHT = { transparent: true, depthWrite: false, blending: AdditiveBlending } as const;

type Corner = Vector3;
type Four<T> = readonly [T, T, T, T];

/** Collects faces and makes one mesh of them. */
export class Shape {
  private readonly data = { position: [] as number[], normal: [] as number[], uv: [] as number[], tone: [] as number[], kind: [] as number[], side: [] as number[] };

  /** Corners counterclockwise as seen from the front, with their places on the surface. */
  quad(corners: Four<Corner>, places: Four<readonly [number, number]>, kind = 0, tone = 1, side = 0): void {
    const { data } = this;
    const [a, b, c, d] = corners;
    const normal = new Vector3().subVectors(c, a).cross(new Vector3().subVectors(d, b)).normalize();
    for (const i of [0, 1, 2, 0, 2, 3]) {
      data.position.push(corners[i].x, corners[i].y, corners[i].z);
      data.normal.push(normal.x, normal.y, normal.z);
      data.uv.push(...places[i]);
      data.tone.push(tone);
      data.kind.push(kind);
      data.side.push(side);
    }
  }

  face(a: Corner, b: Corner, c: Corner, d: Corner, kind = 0, tone = 1): void {
    const [w, h] = [a.distanceTo(b), b.distanceTo(c)];
    this.quad([a, b, c, d], [[0, 0], [w, 0], [w, h], [0, h]], kind, tone);
  }

  /** A bar from one place to another. `up` is roughly where its top points. */
  bar(from: Corner, to: Corner, w: number, h: number, tone = 1, up = new Vector3(0, 1, 0), kind = 0): void {
    const along = to.clone().sub(from).normalize();
    const right = along.clone().cross(up).normalize();
    const top = right.clone().cross(along);
    const at = (end: Corner, i: number, j: number) => end.clone().addScaledVector(right, (i * w) / 2).addScaledVector(top, (j * h) / 2);
    const sides = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
    sides.forEach(([i, j], k) => {
      const [x, y] = sides[(k + 1) % 4];
      this.face(at(to, i, j), at(from, i, j), at(from, x, y), at(to, x, y), kind, tone);
    });
    const ends = (end: Corner, turn: number) => sides.map(([i, j]) => at(end, i * turn, j)) as unknown as Four<Corner>;
    this.face(...ends(from, 1), kind, tone);
    this.face(...ends(to, -1), kind, tone);
  }

  /** An outline in the plane of radius and height, `thick` wide, that stands upright at `angle`. Clockwise, with the middle of the board to the left. */
  fin(outline: ReadonlyArray<readonly [number, number]>, angle: number, thick: number, kind = 0, tone = 1): void {
    const { data } = this;
    const across = around(angle, 0, 0, 1);
    for (const side of [-1, 1]) for (const t of ShapeUtils.triangulateShape(outline.map(([r, y]) => new Vector2(r, y)), [])) {
      for (const i of side > 0 ? t : [t[0], t[2], t[1]]) {
        const p = around(angle, ...outline[i], (side * thick) / 2);
        data.position.push(p.x, p.y, p.z);
        data.normal.push(across.x * side, 0, across.z * side);
        data.uv.push(...outline[i]);
        data.tone.push(tone * 0.8);
        data.kind.push(kind);
        data.side.push(0);
      }
    }
    outline.forEach((p, i) => {
      const o = outline[(i + 1) % outline.length];
      this.face(around(angle, ...p, thick / 2), around(angle, ...o, thick / 2), around(angle, ...o, -thick / 2), around(angle, ...p, -thick / 2), kind, tone);
    });
  }

  /** One side of a round wall that has its middle in the north and is `half` as wide to each side, in radians. The profile goes from the ground up: [radius, height, kind and tone of the face above it]. */
  wall(half: number, profile: ReadonlyArray<readonly [r: number, y: number, kind?: number, tone?: number]>): void {
    for (let j = 0; j + 1 < profile.length; j++) {
      const [r0, y0, kind, tone] = profile[j];
      const [r1, y1] = profile[j + 1];
      const at = (r: number, y: number, k: number) => around(k * half, r / Math.cos(half), y);
      const [w0, w1, h] = [r0 * Math.tan(half), r1 * Math.tan(half), Math.hypot(r1 - r0, y1 - y0)];
      this.quad([at(r0, y0, 1), at(r0, y0, -1), at(r1, y1, -1), at(r1, y1, 1)], [[-w0, 0], [w0, 0], [w1, h], [-w1, h]], kind, tone);
    }
  }

  /** `copies` puts it into several places at once. */
  mesh(material: ShaderMaterial, copies?: readonly Matrix4[]): Mesh {
    const g = new BufferGeometry();
    const size = { position: 3, normal: 3, uv: 2, tone: 1, kind: 1, side: 1 };
    for (const [name, list] of Object.entries(this.data)) g.setAttribute(name, new Float32BufferAttribute(list, size[name as keyof typeof size]));
    const m = copies ? new InstancedMesh(g, material, copies.length) : new Mesh(g, material);
    if (m instanceof InstancedMesh) copies!.forEach((at, i) => m.setMatrixAt(i, at));
    m.frustumCulled = false;
    m.renderOrder = 10; // behind everything of the game, so what the armies cover costs nothing
    return m;
  }
}

/** All around the middle, `count` times. */
export const ring = (count: number): Matrix4[] => Array.from({ length: count }, (_, i) => new Matrix4().makeRotationY((i * 2 * Math.PI) / count));

/** The edge of the board: a slab with a bevel, on a foot that stands back in the dark. */
function rim(kit: Kit): Mesh {
  const R = PLACE.rim;
  const s = new Shape();
  const steps: Array<[out: number, y: number, tone: number]> = [[0, 0, 1.5], [R.bevel, -R.bevel, 1], [R.bevel, -R.slab, 0.3], [-R.back, -R.slab - 0.3, 0.5], [-R.back, -R.foot, 0]];
  /** Corner i, moved out by `d` along both of its sides. */
  const at = (i: number, d: number, y: number): Vector3 => {
    const [p, a, b] = [0, -1, 1].map((k) => OUTLINE[(i + k + OUTLINE.length) % OUTLINE.length]);
    const out = (from: readonly number[], to: readonly number[]) => new Vector2(to[1] - from[1], from[0] - to[0]).normalize();
    const m = out(a, p).add(out(p, b));
    m.multiplyScalar((2 * d) / m.lengthSq());
    return new Vector3(p[0] + m.x, y, p[1] + m.y);
  };
  OUTLINE.forEach((_, i) => {
    for (let j = 0; j + 1 < steps.length; j++) {
      const [o0, y0, tone] = steps[j];
      const [o1, y1] = steps[j + 1];
      s.face(at(i + 1, o1, y1), at(i, o1, y1), at(i, o0, y0), at(i + 1, o0, y0), j === 1 ? 1 : 0, tone * R.tone);
    }
  });
  return s.mesh(kit.solid({
    color: '#3a414a',
    // plates as wide as half a tile
    paint: 'if (vKind == 1) { c *= 1.0 - 0.6 * line(repeat(q.x, 12.5), 0.09, fw.x); c *= 1.0 - 0.5 * line(q.y - 0.45, 0.05, fw.y); }',
  }));
}
