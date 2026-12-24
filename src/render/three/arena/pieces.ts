import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage, ExtrudeGeometry, InstancedBufferAttribute, InstancedMesh,
  MeshStandardMaterial, OctahedronGeometry, PlaneGeometry, ShaderMaterial, Shape, type Material, type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SYMBOLS } from '../../symbols';
import { ARENA } from './style';

const B = ARENA.building;

/** How a surface takes color: its own, team paint, a steady light, a team light, a team light that fills up with uv.x, a roof symbol, or a glowing gem. */
export const KIND = { Plain: 0, Paint: 1, Light: 2, TeamLight: 3, Meter: 4, Symbol: 5, Gem: 6 } as const;

export const white = '#ffffff';
const f = (v: number) => v.toFixed(4);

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
export function profile(p: number[][], width: number, bevel = 0.07): BufferGeometry {
  const g = new ExtrudeGeometry(outline(p.map(([z, y]) => [-z, y])), { depth: width - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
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

/** Sentry turret: a drum on four braced feet. Its guns turn, so they are a piece of their own that points along +x. */
export function turretGeometry(): BufferGeometry {
  const parts = [
    part(plan(regular(8, 1.75, 0.5), 0.3), KIND.Plain, B.trim),
    part(plan(regular(8, 1.35, 0.5), 0.5, 0.08), KIND.Plain, B.shell, [0, 0.25, 0]),
    part(new CylinderGeometry(1.12, 1.12, 0.1, 20), KIND.TeamLight, '#a8a8a8', [0, 0.78, 0]),
    part(new CylinderGeometry(0.85, 0.95, 0.3, 14), KIND.Plain, B.trim, [0, 0.92, 0]),
  ];
  for (let i = 0; i < 4; i++) {
    const foot = join([
      part(profile([[1.1, 0], [1.1, 0.62], [1.7, 0.5], [2.55, 0.16], [2.55, 0]], 0.62, 0.05), KIND.Plain, B.shell),
      part(profile([[1.45, 0.5], [1.45, 0.64], [1.75, 0.58], [2.2, 0.38], [2.2, 0.26]], 0.34, 0.03), KIND.Paint),
    ]);
    parts.push(foot.rotateY(Math.PI / 4 + (i * Math.PI) / 2));
  }
  return join(parts);
}

export function turretGunGeometry(): BufferGeometry {
  const parts = [
    part(plan([[-1.25, -0.5], [-0.8, -0.85], [0.45, -0.85], [1.15, -0.35], [1.15, 0.35], [0.45, 0.85], [-0.8, 0.85], [-1.25, 0.5]], 0.75, 0.09), KIND.Paint, white, [0, 1.05, 0]),
    part(plan([[-0.95, -0.3], [0.35, -0.3], [0.62, 0], [0.35, 0.3], [-0.95, 0.3]], 0.2, 0.04), KIND.Plain, B.trim, [0, 1.76, 0]),
    part(new BoxGeometry(0.12, 0.08, 0.4), KIND.TeamLight, white, [0.98, 1.8, 0]),
  ];
  for (const s of [-1, 1]) {
    parts.push(part(plan([[-0.75, -0.24], [0.95, -0.24], [1.1, 0], [0.95, 0.24], [-0.75, 0.24]], 0.52, 0.06), KIND.Plain, B.shell, [0, 1.12, s * 1.08]));
    parts.push(part(new CylinderGeometry(0.12, 0.12, 1.5, 8).rotateZ(Math.PI / 2), KIND.Plain, B.pale, [1.75, 1.4, s * 1.08]));
    parts.push(part(new CylinderGeometry(0.19, 0.19, 0.34, 8).rotateZ(Math.PI / 2), KIND.Plain, B.trim, [2.4, 1.4, s * 1.08]));
  }
  return join(parts);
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

/** What an elite bunker adds to its hangar: a lit frame around the roof and two swept fins on each side. */
export function eliteGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const ring = plate(2.92, -2.32, 1.17, 0.48);
  ring.forEach(([x0, z0], i) => {
    const [x1, z1] = ring[(i + 1) % ring.length];
    const bar = new BoxGeometry(Math.hypot(x1 - x0, z1 - z0) + 0.1, 0.14, 0.16).rotateY(-Math.atan2(z1 - z0, x1 - x0));
    parts.push(part(bar, KIND.TeamLight, white, [(x0 + x1) / 2, 3.28, (z0 + z1) / 2]));
  });
  for (const s of [-1, 1]) for (const [z, k] of [[-1.7, 1], [0.1, 0.8]]) {
    const fin = join([
      part(plan([[0, -0.75 * k], [1.15 * k, -1.35 * k], [1.15 * k, -0.95 * k], [0, 0.55 * k]], 0.3, 0.05), KIND.Paint, white),
      part(new BoxGeometry(0.09, 0.07, 0.42 * k), KIND.TeamLight, white, [1.15 * k, 0.3, -1.15 * k]),
    ]);
    parts.push((s < 0 ? mirror(fin) : fin).translate(s * 3.0, 2.2, z));
  }
  return join(parts);
}

/** A retired bunker: the door is shut, so nothing comes out any more. */
export function shutterGeometry(): BufferGeometry {
  const slope = Math.atan2(2.45, 1.85);
  const parts = [part(new BoxGeometry(4.5, 0.12, 3.1), KIND.Plain, B.shell)];
  for (let i = -2; i <= 2; i++) parts.push(part(new BoxGeometry(4.5, 0.1, 0.1), KIND.Plain, B.trim, [0, 0.09, i * 0.56]));
  return join(parts.map((g) => g.rotateX(slope).translate(0, 1.55, 2.3)));
}

/** What an upgraded depot adds: a lit strap across its canisters. */
export function depotUpgradeGeometry(): BufferGeometry {
  return join([
    part(plan(plate(1.95, -0.42, 0.42, 0.2), 0.3, 0.06), KIND.Plain, B.trim, [0, 1.05, 0]),
    part(arrow(-0.35, 0.42, 1.35), KIND.TeamLight, white, [0, 0, 0]),
    part(new BoxGeometry(0.9, 0.05, 0.12), KIND.TeamLight, white, [-1.15, 1.36, 0]),
    part(new BoxGeometry(0.9, 0.05, 0.12), KIND.TeamLight, white, [1.15, 1.36, 0]),
  ]);
}

/** Flips a shape left to right and keeps its faces pointing outward. */
function mirror(g: BufferGeometry): BufferGeometry {
  g.scale(-1, 1, 1);
  for (const a of Object.values(g.attributes)) {
    for (let i = 0; i < a.count; i += 3) {
      for (let c = 0; c < a.itemSize; c++) {
        const t = a.getComponent(i + 1, c);
        a.setComponent(i + 1, c, a.getComponent(i + 2, c));
        a.setComponent(i + 2, c, t);
      }
    }
  }
  return g;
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

/** What a hangar does to the floor around it: contact shade, and with a `runway` also light from the door and arrows that lead out. */
export function apronLayer(capacity: number, runway = true): PieceLayer {
  const D = ARENA.door;
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uLight: { value: new Color(B.light) } },
    vertexShader: /* glsl */ `
      attribute vec4 iTeam;
      attribute vec2 iInfo;
      varying vec4 vTeam;
      varying vec2 vP;
      varying float vOpen; // 0 when the door is shut: no light and no arrows
      void main() {
        vTeam = iTeam;
        vOpen = iInfo.y;
        vP = position.xz + vec2(0.0, ${f(APRON_AHEAD)});
        gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      varying vec4 vTeam;
      varying vec2 vP;
      varying float vOpen;
      void main() {
        // contact shade around the plinth
        vec2 d = max(abs(vP - vec2(0.0, 0.05)) - vec2(3.0, 3.1), 0.0);
        float shade = ${f(D.contact)} * pow(1.0 - smoothstep(0.0, 2.6, length(d)), 1.6);
        // light spreading from the door
        float t = clamp((vP.y - 3.9) / 5.0, 0.0, 1.0);
        float u = abs(vP.x) / mix(2.2, 3.7, t);
        float spill = step(3.9, vP.y) * pow(1.0 - t, 1.8) * pow(max(0.0, 1.0 - u * u), 1.2) * ${f(runway ? D.spill : 0)} * vOpen;
        // arrows
        float k = (vP.y - 4.9 + abs(vP.x) * 0.72) / 1.05;
        float i = floor(k);
        float w = fwidth(k);
        float line = smoothstep(0.0, w, fract(k)) * (1.0 - smoothstep(0.17, 0.17 + w, fract(k)));
        float a = line * step(0.0, i) * step(i, 3.0) * (1.0 - smoothstep(0.62, 0.66, abs(vP.x))) * (0.95 - 0.24 * i) * ${f(runway ? D.arrows : 0)} * vOpen;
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
