import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage, ExtrudeGeometry, InstancedBufferAttribute, InstancedMesh,
  MeshStandardMaterial, OctahedronGeometry, PlaneGeometry, ShaderMaterial, Shape, type Material, type Matrix4, type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SYMBOLS } from '../../symbols';
import { ARENA } from './style';

const B = ARENA.building;

/** How a surface takes color: its own, team paint, a steady light, a team light, a team light that fills up with uv.x, a roof symbol, a glowing gem, or a bunker slit whose light has the number uv.x. */
export const KIND = { Plain: 0, Paint: 1, Light: 2, TeamLight: 3, Meter: 4, Symbol: 5, Gem: 6, Slit: 7 } as const;

export const white = '#ffffff';
const f = (v: number) => v.toFixed(4);
/** Which way the lamp is, seen from above. */
export const toLamp = (([x, , z]) => [x / Math.hypot(x, z), z / Math.hypot(x, z)])(ARENA.sun.from);
const rgbOf = (color: string) => { const c = new Color(color); return `vec3(${f(c.r)}, ${f(c.g)}, ${f(c.b)})`; };

/** Bakes a surface kind and color into a geometry so many parts can share one material and one draw call. */
export function part(geo: BufferGeometry, kind: number, color: string = white, pos: [number, number, number] = [0, 0, 0]): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.translate(...pos);
  const n = g.getAttribute('position').count;
  const c = new Color(color);
  const tint = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) tint.set([c.r, c.g, c.b, kind], i * 4);
  g.setAttribute('aTint', new BufferAttribute(tint, 4));
  return g;
}

export function join(parts: BufferGeometry[]): BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('could not merge arena parts');
  return g;
}

export function outline(p: number[][]): Shape {
  const s = new Shape();
  p.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
}

/** Extrudes a side profile of (z, y) points sideways, centered on x = 0. */
export function profile(p: number[][], width: number, bevel = 0.07, bevelSegments = 2): BufferGeometry {
  const g = new ExtrudeGeometry(outline(p.map(([z, y]) => [-z, y])), { depth: width - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments });
  g.translate(0, 0, -(width - 2 * bevel) / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

/** Extrudes a floor plan of (x, z) points upward from y = 0. */
export function plan(p: number[][], height: number, bevel = 0.05): BufferGeometry {
  const g = new ExtrudeGeometry(outline(p.map(([x, z]) => [x, -z])), { depth: height - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
  g.translate(0, 0, bevel);
  g.rotateX(-Math.PI / 2);
  return g;
}

/** A rectangle with cut corners, for plinths and roof plates. */
export function plate(x: number, z0: number, z1: number, cut: number): number[][] {
  return [[-x, z0 + cut], [-x + cut, z0], [x - cut, z0], [x, z0 + cut], [x, z1 - cut], [x - cut, z1], [-x + cut, z1], [-x, z1 - cut]];
}

export function regular(sides: number, r: number, turn = 0): number[][] {
  return Array.from({ length: sides }, (_, i) => {
    const a = ((i + turn) / sides) * Math.PI * 2;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
}

/** Where a Howitzer is put together: a lift with a dark shaft. The gun comes up through it, so its parts are pieces of their own. */
export function gunSiteGeometry(): BufferGeometry {
  const parts = [
    part(plan(plate(2.4, -2.4, 2.4, 0.5), 0.2), KIND.Plain, B.trim),
    part(new PlaneGeometry(3.7, 2.7).rotateX(-Math.PI / 2), KIND.Plain, B.deckDark, [0, 0.21, 0]),
  ];
  for (const s of [-1, 1]) {
    parts.push(part(plan([[-2.1, -0.24], [2.1, -0.24], [2.1, 0.24], [-2.1, 0.24]], 0.4, 0.06), KIND.Paint, white, [0, 0.16, s * 1.85]));
    parts.push(part(new BoxGeometry(3.7, 0.04, 0.07), KIND.Light, '#c4cede', [0, 0.23, s * 1.4]));
  }
  return join(parts);
}

/** The gun on the lift, pointing along +x. Its barrel is short enough to stay inside the shaft on the way up. */
export function gunHullGeometry(): BufferGeometry {
  return join([
    part(plan([[-1.65, -0.85], [-1.35, -1.1], [1.1, -1.1], [1.65, -0.6], [1.65, 0.6], [1.1, 1.1], [-1.35, 1.1], [-1.65, 0.85]], 0.8, 0.08), KIND.Plain, B.shell),
    part(plan([[-1.25, -0.5], [-0.9, -0.75], [0.35, -0.75], [0.75, -0.35], [0.75, 0.35], [0.35, 0.75], [-0.9, 0.75], [-1.25, 0.5]], 0.6, 0.08), KIND.Paint, white, [-0.1, 0.72, 0]),
    part(new CylinderGeometry(0.2, 0.26, 1.5, 10).rotateZ(-Math.PI / 2 + 0.12), KIND.Plain, B.pale, [1.0, 1.15, 0]),
  ]);
}
/** How far below the floor the gun starts. */
export const LIFT_DEPTH = 1.75;

/** The arch that slides over the gun while it is being built. */
export function gantryGeometry(): BufferGeometry {
  const parts = [
    part(new BoxGeometry(0.34, 0.24, 4.0), KIND.Plain, B.pale, [0, 2.3, 0]),
    part(new BoxGeometry(0.1, 0.05, 2.6), KIND.TeamLight, white, [0, 2.44, 0]),
  ];
  for (const s of [-1, 1]) parts.push(part(new BoxGeometry(0.34, 1.9, 0.24), KIND.Plain, B.shell, [0, 1.4, s * 1.88]));
  return join(parts);
}

/** A burnt hole about 1 across, with one edge that still glows. It is laid on armor wherever a building got hurt. */
export function scarGeometry(): BufferGeometry {
  const blot = (r: number, seed: number) => Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI * 2;
    const d = r * (0.62 + 0.38 * Math.abs(Math.sin(i * 2.3 + seed * 5)));
    return [Math.cos(a) * d * 1.25, Math.sin(a) * d];
  });
  return join([
    part(plan(blot(1.35, 0), 0.03, 0.005), KIND.Plain, '#0b0c0e'),
    part(plan(blot(0.78, 0.2), 0.045, 0.005), KIND.Light, '#7a2606'),
    // off center, so only one side of the hole still glows
    part(plan(blot(0.8, 0.2), 0.06, 0.005), KIND.Plain, '#050506', [0.13, 0, -0.1]),
  ]);
}

/** Crystals grow from one shard to a small cluster with their value. */
export function crystalGeometry(shards: number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < shards; i++) {
    const a = i * 2.4;
    const s = i ? 0.62 - i * 0.05 : 1;
    const r = i ? 0.42 : 0;
    const g = new OctahedronGeometry(1).scale(0.4 * s, 0.85 * s, 0.4 * s).rotateZ(-0.32 * Math.sign(r)).rotateY(a);
    g.computeVertexNormals();
    parts.push(part(g, KIND.Gem, white, [Math.cos(a) * r, 0.78 * s, -Math.sin(a) * r]));
  }
  return join(parts);
}

/** Packs how burnt a piece is, 0 to 1, into its lit slits, which are whole numbers. */
export const charred = (slits: number, burnt: number): number => slits + burnt * 0.499;

const C = B.close;
/** Whether the camera is low and close, 0 or 1, and the picture of clouds and ridges that wear and dirt are made of. For all materials of all pieces. */
export const CLOSE = { uClose: { value: 0 }, uNoise: { value: null as Texture | null } };

/** What only shows from close by, on shapes that went through `refine` and `shade` in closeup.ts: bare steel, scratches, soft spots, dirt. */
const WORN = /* glsl */ `
  float bare = 0.0, uneven = 0.0, open = 1.0;
  if (uClose > 0.5 && vShade > 0.5 && (kind == ${KIND.Plain} || kind == ${KIND.Paint})) {
    open = vShade - 1.0;
    vec4 soft = texture2D(uNoise, vSheet * ${f(C.soft)} + vTint.r), fine = texture2D(uNoise, vSheet.yx * ${f(C.fine)} + vTint.g);
    float edge = min(vEdge.x, min(vEdge.y, vEdge.z));
    float torn = soft.g * 0.4 + fine.r * 0.6 + ${f(C.rag.pull)} * (1.0 - edge / ${f(C.reach)});
    bare = smoothstep(${f(C.rag.from)}, ${f(C.rag.to)}, torn) * step(edge, ${f(2 * C.reach)});
    float line = max(smoothstep(0.66, 0.70, texture2D(uNoise, vec2(vSheet.x * 1.3 + vSheet.y * 0.4, vSheet.y * 0.07)).r),
                     smoothstep(0.67, 0.71, texture2D(uNoise, vec2(vSheet.x * 0.06, vSheet.y * 1.5 - vSheet.x * 0.5)).g));
    bare = max(bare, line * smoothstep(0.52, 0.66, soft.b) * ${f(C.scratches)});
    // dark frames keep more of their paint, or every one of them would be a bright line
    bare *= smoothstep(0.1, 0.5, open) * mix(${f(C.worn.dark)}, ${f(C.worn.light)}, smoothstep(0.012, 0.06, dot(own, vec3(0.3, 0.55, 0.15))));
    uneven = (fine.g - 0.5) * ${f(C.uneven)};
    own *= mix(${f(C.spots[0])}, ${f(C.spots[1])}, smoothstep(0.3, 0.7, soft.r));
    // dirt gathers in the hollows and runs down from them
    float runs = smoothstep(0.5, 0.72, texture2D(uNoise, vec2(vSheet.x * 0.9, vSheet.y * 0.09)).g) * smoothstep(0.35, 0.65, soft.a);
    own *= 1.0 - ${f(C.dirt)} * max(runs, 1.0 - smoothstep(0.1, 0.7, open));
    own = mix(own, ${rgbOf(C.bare)}, bare);
  }`;

/** The one material for everything built on the board. `close` is false for what never stands before a camera that is low and close. */
export function pieceMaterial(symbols: Texture, close = true): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ roughness: B.steel.rough, metalness: B.steel.metal });
  m.onBeforeCompile = (s) => {
    s.uniforms.uSym = { value: symbols };
    Object.assign(s.uniforms, CLOSE);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aTint; attribute vec4 iTeam; attribute vec4 iInfo; attribute vec3 aEdge; attribute vec2 aSheet; attribute float aShade;
        varying vec4 vTint; varying vec4 vTeam; varying vec3 vInfo; varying vec2 vAt; varying vec2 vSpot; varying vec3 vPiece;
        varying vec3 vEdge; varying vec2 vSheet; varying float vShade;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vTint = aTint; vTeam = iTeam; vInfo = iInfo.xyz; vAt = uv; vSpot = position.xz; vPiece = position;
        vEdge = aEdge; vSheet = aSheet; vShade = aShade;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vTint; varying vec4 vTeam; varying vec3 vInfo; varying vec2 vAt; varying vec2 vSpot; varying vec3 vPiece;
        varying vec3 vEdge; varying vec2 vSheet; varying float vShade;
        uniform sampler2D uSym; uniform sampler2D uNoise; uniform float uClose;
        vec3 gLight;
        const vec2 LAMP = vec2(${f(toLamp[0])}, ${f(toLamp[1])});
        float dot3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        /** Smooth blotches through a solid, 0 to 1. */
        float blot(vec3 p) {
          vec3 i = floor(p), a = p - i;
          a = a * a * (3.0 - 2.0 * a);
          vec2 o = vec2(0.0, 1.0);
          return mix(mix(mix(dot3(i), dot3(i + o.yxx), a.x), mix(dot3(i + o.xyx), dot3(i + o.yyx), a.x), a.y),
                     mix(mix(dot3(i + o.xxy), dot3(i + o.yxy), a.x), mix(dot3(i + o.xyy), dot3(i + 1.0), a.x), a.y), a.z);
        }
        float sign01(vec2 at) { return texture2D(uSym, vec2((at.x + vInfo.x) / ${f(SYMBOLS)}, 1.0 - at.y)).a; }
        /** Team paint: glossy, so it is brighter on the side of the lamp. */
        vec3 enamel() { return vTeam.rgb * ${f(B.paint)} * (1.0 + ${f(B.enamel.falls)} * dot(vSpot, LAMP)); }`)
      .replace('#include <map_fragment>', /* glsl */ `
        int kind = int(vTint.w + 0.5);
        vec3 own = vTint.rgb;
        gLight = vec3(0.0);
        if (kind == ${KIND.Paint}) own *= enamel();
        else if (kind == ${KIND.Light}) { gLight = own; own = vec3(0.0); }
        else if (kind == ${KIND.TeamLight}) { gLight = own * vTeam.rgb * ${f(B.teamLight)}; own = vec3(0.0); }
        else if (kind == ${KIND.Meter}) {
          gLight = vTeam.rgb * ${f(B.teamLight)} * (vAt.x < vInfo.y ? 1.0 : 0.2);
          own = vec3(0.0);
        } else if (kind == ${KIND.Symbol}) {
          // the plane lies on the paint and brings its own, so the edge of the sign is smooth
          float s = sign01(vAt), w = max(fwidth(s), 0.02);
          vec2 toward = vec2(LAMP.x, -LAMP.y) * ${f(B.inlay.edge)};
          float near = sign01(vAt + toward), far = sign01(vAt - toward);
          float inside = smoothstep(0.5 - w, 0.5 + w, s);
          vec3 paint = enamel() * (1.0 + ${f(B.inlay.lit)} * clamp(near - s, 0.0, 1.0));
          own = mix(paint, own * (1.0 - ${f(B.inlay.dark)} * clamp(s - near, 0.0, 1.0)) + enamel() * 0.12 * clamp(s - far, 0.0, 1.0), inside);
        } else if (kind == ${KIND.Slit}) {
          own = vec3(0.0);
          if (mod(floor(vInfo.z / exp2(floor(vAt.x - 0.5)) + 0.01), 2.0) > 0.5) gLight = ${rgbOf(B.slit)};
        } else if (kind == ${KIND.Gem}) {
          own = vTeam.rgb * ${f(ARENA.crystal.body)};
          gLight = vTeam.rgb * ${f(ARENA.crystal.glow)};
        }
        ${close ? WORN : 'float bare = 0.0, uneven = 0.0, open = 1.0;'}
        // what burnt out is matte and blotched with soot, see charred()
        float burnt = min(1.0, fract(vInfo.z + 0.0005) * 2.0);
        if (burnt > 0.0) {
          float soot = blot(vPiece * ${f(ARENA.soot.scale)}) * 0.65 + blot(vPiece * ${f(ARENA.soot.scale * 2.7)}) * 0.35;
          own = mix(own, vec3(dot(own, vec3(0.3, 0.55, 0.15))), burnt * ${f(ARENA.soot.ash)});
          own *= mix(1.0, mix(${f(ARENA.soot.dark)}, ${f(ARENA.soot.light)}, smoothstep(0.3, 0.7, soot)), burnt);
          // pale ash settles on what faces up, so the pieces keep their edges
          float up = dot(normalize(vNormal), normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
          own += ${rgbOf(ARENA.soot.dust)} * burnt * smoothstep(0.55, 0.95, up) * smoothstep(0.25, 0.75, soot);
        }
        diffuseColor.rgb = own * vTeam.a;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nif (kind == ${KIND.Paint} || kind == ${KIND.Symbol}) roughnessFactor = ${f(B.enamel.rough)};
roughnessFactor = mix(roughnessFactor + uneven, ${f(C.polish)}, bare);
roughnessFactor = mix(roughnessFactor, 0.95, burnt);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\nif (kind == ${KIND.Paint} || kind == ${KIND.Symbol}) metalnessFactor = 0.0;
metalnessFactor = mix(metalnessFactor, ${f(C.metal)}, bare) * (1.0 - burnt);
// black metal mirrors nothing, so what has a light of its own stays as it is
if (kind == ${KIND.Light}) metalnessFactor = mix(metalnessFactor, 1.0, uClose);`)
      .replace('#include <aomap_fragment>', /* glsl */ `
        float dim = mix(1.0, open, ${f(C.shade)});
        reflectedLight.indirectDiffuse *= dim;
        reflectedLight.indirectSpecular *= dim;`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gLight * vTeam.a;');
  };
  return m;
}

/** All copies of one piece in a single draw call. */
export class PieceLayer {
  readonly mesh: InstancedMesh;
  private team: InstancedBufferAttribute;
  /** Symbol, fill and lit slits, and the row a `RigLayer` finds the building's pieces in. */
  protected info: InstancedBufferAttribute;
  protected n = 0;
  /** Something did not fit since the frame began. */
  protected full = false;

  constructor(geometry: BufferGeometry, material: Material, readonly capacity: number, shadows = true) {
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.team = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.info = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    geometry.setAttribute('iTeam', this.team);
    geometry.setAttribute('iInfo', this.info);
    this.mesh.castShadow = this.mesh.receiveShadow = shadows;
    this.mesh.frustumCulled = false;
    // see `shadowBy` in closeup.ts
    this.mesh.onBeforeShadow = (...[, , , , g]) => { if (g.userData.shadow) g.setDrawRange(g.userData.shadow, Infinity); };
    this.mesh.onAfterShadow = (...[, , , , g]) => { if (g.userData.shadow) g.setDrawRange(0, g.userData.shadow); };
  }

  begin(): void {
    this.n = 0;
    this.full = false;
  }

  /** Whether there is nothing to draw in this frame. */
  get empty(): boolean {
    return this.n === 0;
  }

  /** `tone` darkens the whole piece. `symbol` and `fill` drive a bunker's roof and its next-unit lights, `slits` has one bit per lit slit. */
  add(x: number, y: number, z: number, scale: number, rise: number, yaw: number, col: readonly number[], tone: number, symbol = 0, fill = 1, slits = 0): void {
    if ((this.full = this.n >= this.capacity)) return;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const c = Math.cos(yaw) * scale;
    const s = Math.sin(yaw) * scale;
    m.set([c, 0, s, 0, 0, scale * rise, 0, 0, -s, 0, c, 0, x, y, z, 1], this.n * 16);
    (this.team.array as Float32Array).set([col[0], col[1], col[2], tone], this.n * 4);
    (this.info.array as Float32Array).set([symbol, fill, slits, 0], this.n * 4);
    this.n++;
  }

  /** Draws the same copies in another shape. */
  reshape(geometry: BufferGeometry): void {
    geometry.setAttribute('iTeam', this.team);
    geometry.setAttribute('iInfo', this.info);
    this.mesh.geometry = geometry;
  }

  /** Adds a piece with any position, turn and size. */
  place(matrix: Matrix4, col: readonly number[], tone: number, symbol = 0, fill = 1, slits = 0): void {
    if ((this.full = this.n >= this.capacity)) return;
    matrix.toArray(this.mesh.instanceMatrix.array as Float32Array, this.n * 16);
    (this.team.array as Float32Array).set([col[0], col[1], col[2], tone], this.n * 4);
    (this.info.array as Float32Array).set([symbol, fill, slits, 0], this.n * 4);
    this.n++;
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    for (const a of [this.mesh.instanceMatrix, this.team, this.info]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
  }
}

/** Half size of the floor patch around a bunker. */
const APRON = 6;

/** Soft shade on the floor around a bunker, so it sits on the board. */
export function apronLayer(capacity: number): PieceLayer {
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 iTeam;
      varying float vTone;
      varying vec2 vP;
      void main() {
        vTone = iTeam.a;
        vP = position.xz;
        gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float vTone;
      varying vec2 vP;
      void main() {
        // distance to an octagon
        vec2 q = abs(vP);
        float d = max(max(q.x, q.y), (q.x + q.y) * 0.7071) - 3.2;
        float shade = ${f(ARENA.contact.building)} * pow(1.0 - smoothstep(0.0, ${f(ARENA.contact.spread * 1.6)}, d), 1.6);
        if (shade < 0.003) discard;
        gl_FragColor = vec4(0.0, 0.0, 0.0, shade * vTone);
      }`,
  });
  const l = new PieceLayer(new PlaneGeometry(APRON * 2, APRON * 2).rotateX(-Math.PI / 2), mat, capacity, false);
  l.mesh.renderOrder = 0.5;
  return l;
}
