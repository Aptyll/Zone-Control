import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage, ExtrudeGeometry, InstancedBufferAttribute, InstancedMesh,
  MeshStandardMaterial, OctahedronGeometry, PlaneGeometry, ShaderMaterial, Shape, type Material, type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SYMBOLS } from '../../symbols';
import { ARENA } from './style';

const B = ARENA.building;

/** How a surface takes color: its own, team paint, a steady light, a team light, a team light that fills up with uv.x, a roof symbol, or a glowing gem. */
const KIND = { Plain: 0, Paint: 1, Light: 2, TeamLight: 3, Meter: 4, Symbol: 5, Gem: 6 } as const;

const white = '#ffffff';
const f = (v: number) => v.toFixed(4);

/** Bakes a surface kind and color into a geometry so many parts can share one material and one draw call. */
function part(geo: BufferGeometry, kind: number, color: string = white, pos: [number, number, number] = [0, 0, 0]): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.translate(...pos);
  const n = g.getAttribute('position').count;
  const c = new Color(color);
  const tint = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) tint.set([c.r, c.g, c.b, kind], i * 4);
  g.setAttribute('aTint', new BufferAttribute(tint, 4));
  return g;
}

function join(parts: BufferGeometry[]): BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('could not merge arena parts');
  return g;
}

function outline(p: number[][]): Shape {
  const s = new Shape();
  p.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
}

/** Extrudes a side profile of (z, y) points sideways, centered on x = 0. */
function profile(p: number[][], width: number, bevel = 0.07): BufferGeometry {
  const g = new ExtrudeGeometry(outline(p.map(([z, y]) => [-z, y])), { depth: width - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
  g.translate(0, 0, -(width - 2 * bevel) / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

/** Extrudes a floor plan of (x, z) points upward from y = 0. */
function plan(p: number[][], height: number, bevel = 0.05): BufferGeometry {
  const g = new ExtrudeGeometry(outline(p.map(([x, z]) => [x, -z])), { depth: height - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
  g.translate(0, 0, bevel);
  g.rotateX(-Math.PI / 2);
  return g;
}

/** A rectangle with cut corners, for plinths and roof plates. */
function plate(x: number, z0: number, z1: number, cut: number): number[][] {
  return [[-x, z0 + cut], [-x + cut, z0], [x - cut, z0], [x, z0 + cut], [x, z1 - cut], [x - cut, z1], [-x + cut, z1], [-x, z1 - cut]];
}

function regular(sides: number, r: number, turn = 0): number[][] {
  return Array.from({ length: sides }, (_, i) => {
    const a = ((i + turn) / sides) * Math.PI * 2;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
}

/** One arrowhead lying flat and pointing toward +z. */
function arrow(z: number, w: number, y: number): BufferGeometry {
  const t = 0.13;
  return plan([[-w, z], [0, z + w * 0.72], [w, z], [w, z + t], [0, z + w * 0.72 + t], [-w, z + t]], 0.03, 0.005).translate(0, y, 0);
}

/** Outline of the hangar model from its center: half its footprint, then its real edges with the plinth and the ramp. */
export const HANGAR = { half: 3, side: 3.35, front: 4.35, back: 3.4 };

/**
 * The bunker: a 6 by 6 hangar. +z is the open front. The camera tilt hides a door that faces away,
 * so every hangar opens toward the camera whatever side of the board it stands on.
 */
export function hangarGeometry(): BufferGeometry {
  const wall = () => profile([[-3, 0], [-3, 1.7], [-2.3, 2.75], [0.5, 2.95], [1.25, 2.7], [3.15, 0.75], [3.3, 0]], 0.75);
  const roof = [
    part(plan(plate(3.05, -2.45, 1.3, 0.55), 0.36, 0.08), KIND.Plain, B.trim),
    part(plan(plate(2.75, -2.15, 1.0, 0.4), 0.16), KIND.Paint, white, [0, 0.32, 0]),
    part(new PlaneGeometry(2.95, 2.95).rotateX(-Math.PI / 2), KIND.Symbol, B.icon, [0, 0.5, -0.57]),
  ];
  // slim vents either side of the symbol break up the painted panel
  for (const s of [-1, 1]) for (const [x, d] of [[1.95, 1.9], [2.2, 1.5]]) roof.push(part(new BoxGeometry(0.09, 0.03, d), KIND.Plain, B.trim, [s * x, 0.485, -0.57]));
  const parts = roof.map((g) => g.rotateX(-0.035).translate(0, 2.86, 0));

  parts.push(part(plan(plate(3.35, -3.4, 3.5, 0.4), 0.16), KIND.Plain, B.trim));
  parts.push(part(profile([[-3.05, 0], [-3.05, 1.6], [-2.35, 2.7], [-1.6, 2.8], [-1.6, 0]], 5), KIND.Plain, B.shell));
  // the deck runs from darkness under the roof into the light, which makes it read as an opening
  const deck = part(new PlaneGeometry(4.6, 5, 1, 8).rotateX(-Math.PI / 2), KIND.Plain, B.deck, [0, 0.18, 0.95]);
  const dark = new Color(B.deckDark);
  const lit = new Color(B.deck);
  const pos = deck.getAttribute('position');
  const tint = deck.getAttribute('aTint');
  for (let i = 0; i < pos.count; i++) {
    const k = Math.max(0, Math.min(1, (pos.getZ(i) - 0.4) / 2.6));
    const c = dark.clone().lerp(lit, k);
    tint.setXYZ(i, c.r, c.g, c.b);
  }
  parts.push(deck);
  parts.push(part(profile([[3.3, 0], [3.3, 0.14], [4.35, 0.02], [4.35, 0]], 4.5, 0.005), KIND.Plain, B.deck));
  for (let i = 0; i < 4; i++) parts.push(part(arrow(1.1 + i * 0.55, 0.42, 0.185), KIND.TeamLight, ['#9a9a9a', '#b4b4b4', '#cecece', '#e8e8e8'][i]));
  for (const s of [-1, 1]) {
    parts.push(part(wall(), KIND.Plain, B.shell, [s * 2.68, 0, 0]));
    parts.push(part(new BoxGeometry(0.07, 0.05, 4.4), KIND.Light, '#c4cede', [s * 2.24, 0.22, 1.1]));
    // the team line down each arm fills up as the next unit gets ready
    const strip = new BoxGeometry(0.16, 0.05, 2.5);
    const uv = strip.getAttribute('uv');
    const p = strip.getAttribute('position');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getZ(i) / 2.5 + 0.5, 0);
    parts.push(part(strip.rotateX(Math.atan2(1.95, 1.9)), KIND.Meter, white, [s * 2.68, 1.8, 2.24]));
  }
  parts.push(part(new BoxGeometry(4.3, 0.06, 0.06), KIND.Light, '#c4cede', [0, 2.86, 1.36]));
  return join(parts);
}

/** Supply depot: three sealed canisters on a tray. */
export function depotGeometry(): BufferGeometry {
  const parts = [
    part(plan(plate(2.1, -2.1, 2.1, 0.4), 0.22), KIND.Plain, B.trim),
    part(plan(plate(1.9, -1.9, 1.9, 0.35), 0.3), KIND.Plain, B.shell, [0, 0.12, 0]),
  ];
  for (const x of [-1.15, 0, 1.15]) {
    parts.push(part(plan(plate(0.46, -1.55, 1.55, 0.2), 0.8, 0.07), KIND.Paint, white, [x, 0.4, 0]));
    for (const z of [-0.75, 0.75]) parts.push(part(new BoxGeometry(1.0, 0.84, 0.16), KIND.Plain, B.trim, [x, 0.8, z]));
  }
  return join(parts);
}

/** Sensor tower: a slim mast. The dish turns, so it is a piece of its own. */
export function sensorGeometry(): BufferGeometry {
  return join([
    part(plan(regular(8, 1.55, 0.5), 0.24), KIND.Plain, B.trim),
    part(plan(regular(8, 1.2, 0.5), 0.3), KIND.Paint, white, [0, 0.18, 0]),
    part(new CylinderGeometry(0.2, 0.5, 1.9, 8), KIND.Plain, B.shell, [0, 1.35, 0]),
    part(new CylinderGeometry(0.34, 0.34, 0.1, 12), KIND.TeamLight, '#cccccc', [0, 2.3, 0]),
  ]);
}

export const DISH_HEIGHT = 2.35;
export function dishGeometry(): BufferGeometry {
  const bowl = new CylinderGeometry(1.05, 0.35, 0.3, 14, 1, false, 0, Math.PI).rotateY(Math.PI / 2);
  return join([
    part(bowl, KIND.Paint, white, [0, 0.2, 0]),
    part(new BoxGeometry(1.0, 0.06, 0.08), KIND.Plain, B.pale, [0.5, 0.36, 0]),
    part(new BoxGeometry(0.16, 0.16, 0.16), KIND.TeamLight, white, [1.0, 0.38, 0]),
  ]);
}

/** Shield tower: four fins around a floating core. */
export function shieldGeometry(): BufferGeometry {
  const parts = [
    part(plan(regular(8, 1.55, 0.5), 0.24), KIND.Plain, B.trim),
    part(plan(regular(8, 1.0, 0.5), 0.22), KIND.Plain, B.shell, [0, 0.2, 0]),
  ];
  for (let i = 0; i < 4; i++) {
    const fin = join([
      part(profile([[0.72, 0], [0.62, 1.2], [0.95, 1.75], [1.3, 1.2], [1.35, 0]], 0.34, 0.05), KIND.Paint, white, [0, 0.2, 0]),
      part(new BoxGeometry(0.08, 0.9, 0.05), KIND.TeamLight, '#cccccc', [0, 0.9, 0.66]),
    ]);
    parts.push(fin.rotateY(Math.PI / 4 + (i * Math.PI) / 2));
  }
  return join(parts);
}

/** Sentry turret: a low drum. Its guns turn, so they are a piece of their own that points along +x. */
export function turretGeometry(): BufferGeometry {
  return join([
    part(plan(regular(8, 2.4, 0.5), 0.26), KIND.Plain, B.trim),
    part(new CylinderGeometry(1.25, 1.7, 0.9, 10), KIND.Plain, B.shell, [0, 0.65, 0]),
    part(new CylinderGeometry(1.32, 1.32, 0.1, 16), KIND.TeamLight, '#cccccc', [0, 1.1, 0]),
  ]);
}

export function turretGunGeometry(): BufferGeometry {
  const parts = [
    part(new BoxGeometry(1.7, 0.7, 1.3), KIND.Paint, white, [-0.1, 1.55, 0]),
    part(new BoxGeometry(0.7, 0.3, 0.9), KIND.Plain, B.trim, [-0.5, 2.0, 0]),
  ];
  for (const s of [-0.85, 0.85]) {
    parts.push(part(new BoxGeometry(1.5, 0.46, 0.4), KIND.Plain, B.shell, [0.2, 1.55, s]));
    parts.push(part(new CylinderGeometry(0.13, 0.13, 1.5, 8).rotateZ(Math.PI / 2), KIND.Plain, B.pale, [1.6, 1.55, s]));
  }
  return join(parts);
}

/** Where a Howitzer is being put together: a cradle the gun rises out of. */
export function gunSiteGeometry(): BufferGeometry {
  const parts = [part(plan(plate(2.4, -2.4, 2.4, 0.5), 0.2), KIND.Plain, B.trim)];
  for (const s of [-1, 1]) {
    parts.push(part(new BoxGeometry(4.0, 0.5, 0.4), KIND.Paint, white, [0, 0.42, s * 1.9]));
    for (const x of [-1.6, 1.6]) parts.push(part(new BoxGeometry(0.25, 2.6, 0.25), KIND.Plain, B.shell, [x, 1.4, s * 1.9]));
  }
  for (const x of [-1.6, 1.6]) parts.push(part(new BoxGeometry(0.3, 0.3, 4.1), KIND.Plain, B.shell, [x, 2.7, 0]));
  parts.push(part(new BoxGeometry(2.6, 1.0, 1.6), KIND.Paint, white, [-0.3, 0.8, 0]));
  parts.push(part(new CylinderGeometry(0.24, 0.3, 3.2, 10).rotateZ(Math.PI / 2 + 0.25), KIND.Plain, B.pale, [1.1, 1.6, 0]));
  return join(parts);
}

/** What an elite bunker adds to its hangar: two lit pylons at the back and a bright bar over the door. */
export function eliteGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [part(new BoxGeometry(4.7, 0.16, 0.16), KIND.TeamLight, white, [0, 3.2, 1.3])];
  for (const s of [-1, 1]) {
    parts.push(part(profile([[-3.3, 0], [-3.1, 3.9], [-2.5, 4.4], [-1.9, 2.6], [-1.9, 0]], 0.5), KIND.Paint, white, [s * 3.25, 0, 0]));
    parts.push(part(new BoxGeometry(0.12, 2.2, 0.12), KIND.TeamLight, white, [s * 3.55, 2.4, -2.5]));
  }
  return join(parts);
}

/** The central watchtower: neutral, with a ring that takes the color of whoever holds it. */
export function towerGeometry(radius: number): BufferGeometry {
  return join([
    part(plan(regular(8, radius, 0.5), 0.3), KIND.Plain, B.trim),
    part(plan(regular(8, radius * 0.72, 0.5), 0.5, 0.08), KIND.Plain, B.shell, [0, 0.2, 0]),
    part(new CylinderGeometry(radius * 0.56, radius * 0.56, 0.08, 20), KIND.TeamLight, '#b0b0b0', [0, 0.72, 0]),
    part(new CylinderGeometry(radius * 0.22, radius * 0.46, 2.6, 8), KIND.Plain, B.shell, [0, 1.9, 0]),
    part(new CylinderGeometry(radius * 0.4, radius * 0.26, 0.28, 8), KIND.Plain, B.trim, [0, 3.25, 0]),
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

/** The one material for everything built on the board. */
export function pieceMaterial(symbols: Texture): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ roughness: 0.44, metalness: 0.28 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uSym = { value: symbols };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aTint; attribute vec4 iTeam; attribute vec2 iInfo;
        varying vec4 vTint; varying vec4 vTeam; varying vec2 vInfo; varying vec2 vAt;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint = aTint; vTeam = iTeam; vInfo = iInfo; vAt = uv;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vTint; varying vec4 vTeam; varying vec2 vInfo; varying vec2 vAt;
        uniform sampler2D uSym;
        vec3 gLight;`)
      .replace('#include <map_fragment>', /* glsl */ `
        int kind = int(vTint.w + 0.5);
        vec3 own = vTint.rgb;
        gLight = vec3(0.0);
        if (kind == ${KIND.Paint}) own *= vTeam.rgb * ${f(B.paint)};
        else if (kind == ${KIND.Light}) { gLight = own; own = vec3(0.0); }
        else if (kind == ${KIND.TeamLight}) { gLight = own * vTeam.rgb * ${f(B.teamLight)}; own = vec3(0.0); }
        else if (kind == ${KIND.Meter}) {
          gLight = vTeam.rgb * ${f(B.teamLight)} * (vAt.x < vInfo.y ? 1.0 : 0.2);
          own = vec3(0.0);
        } else if (kind == ${KIND.Symbol}) {
          if (texture2D(uSym, vec2((vAt.x + vInfo.x) / ${f(SYMBOLS)}, 1.0 - vAt.y)).a < 0.5) discard;
        } else if (kind == ${KIND.Gem}) {
          own = vTeam.rgb * ${f(ARENA.crystal.body)};
          gLight = vTeam.rgb * ${f(ARENA.crystal.glow)};
        }
        diffuseColor.rgb = own * vTeam.a;`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gLight * vTeam.a;');
  };
  return m;
}

/** All copies of one piece in a single draw call. */
export class PieceLayer {
  readonly mesh: InstancedMesh;
  private team: InstancedBufferAttribute;
  private info: InstancedBufferAttribute;
  private n = 0;

  constructor(geometry: BufferGeometry, material: Material, readonly capacity: number, shadows = true) {
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.team = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.info = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    geometry.setAttribute('iTeam', this.team);
    geometry.setAttribute('iInfo', this.info);
    this.mesh.castShadow = this.mesh.receiveShadow = shadows;
    this.mesh.frustumCulled = false;
  }

  begin(): void {
    this.n = 0;
  }

  /** `tone` darkens the whole piece. `symbol` and `fill` drive the hangar's roof and its arm lights. */
  add(x: number, y: number, z: number, scale: number, rise: number, yaw: number, col: readonly number[], tone: number, symbol = 0, fill = 1): void {
    if (this.n >= this.capacity) return;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const c = Math.cos(yaw) * scale;
    const s = Math.sin(yaw) * scale;
    m.set([c, 0, s, 0, 0, scale * rise, 0, 0, -s, 0, c, 0, x, y, z, 1], this.n * 16);
    (this.team.array as Float32Array).set([col[0], col[1], col[2], tone], this.n * 4);
    (this.info.array as Float32Array).set([symbol, fill], this.n * 2);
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

/** Half size of the floor patch around a hangar, and how far its center sits in front of the building. */
const APRON = 9;
export const APRON_AHEAD = 2.4;

/** What a hangar does to the floor around it: contact shade, light from the door, and arrows that lead out. */
export function apronLayer(capacity: number): PieceLayer {
  const D = ARENA.door;
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uLight: { value: new Color(B.light) } },
    vertexShader: /* glsl */ `
      attribute vec4 iTeam;
      varying vec4 vTeam;
      varying vec2 vP;
      void main() {
        vTeam = iTeam;
        vP = position.xz + vec2(0.0, ${f(APRON_AHEAD)});
        gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      varying vec4 vTeam;
      varying vec2 vP;
      void main() {
        // contact shade around the plinth
        vec2 d = max(abs(vP - vec2(0.0, 0.05)) - vec2(3.0, 3.1), 0.0);
        float shade = ${f(D.contact)} * pow(1.0 - smoothstep(0.0, 2.6, length(d)), 1.6);
        // light spreading from the door
        float t = clamp((vP.y - 3.9) / 5.0, 0.0, 1.0);
        float u = abs(vP.x) / mix(2.2, 3.7, t);
        float spill = step(3.9, vP.y) * pow(1.0 - t, 1.8) * pow(max(0.0, 1.0 - u * u), 1.2) * ${f(D.spill)};
        // arrows
        float k = (vP.y - 4.9 + abs(vP.x) * 0.72) / 1.05;
        float i = floor(k);
        float w = fwidth(k);
        float line = smoothstep(0.0, w, fract(k)) * (1.0 - smoothstep(0.17, 0.17 + w, fract(k)));
        float a = line * step(0.0, i) * step(i, 3.0) * (1.0 - smoothstep(0.62, 0.66, abs(vP.x))) * (0.95 - 0.24 * i) * ${f(D.arrows)};
        // layered back to front, premultiplied: shade, light, arrows
        vec4 c = vec4(0.0, 0.0, 0.0, shade);
        c = vec4(uLight, 1.0) * spill + c * (1.0 - spill);
        c = vec4(vTeam.rgb, 1.0) * a + c * (1.0 - a);
        if (c.a < 0.003) discard;
        gl_FragColor = vec4(c.rgb / c.a, c.a * vTeam.a);
        #include <colorspace_fragment>
      }`,
  });
  const l = new PieceLayer(new PlaneGeometry(APRON * 2, APRON * 2).rotateX(-Math.PI / 2), mat, capacity, false);
  l.mesh.renderOrder = 0.5;
  return l;
}
