import {
  BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage, Euler, IcosahedronGeometry, InstancedMesh, LatheGeometry, Matrix4, MeshStandardMaterial,
  Quaternion, Vector2, Vector3,
} from 'three';
import { LOOK } from '../forge/siege/look';

interface Chunk {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number; // spin
  q: Quaternion;
  size: Vector3;
  age: number;
  life: number;
  delay: number;
}

const m4 = new Matrix4();
const pos = new Vector3();
const spin = new Quaternion();
const euler = new Euler();
const scl = new Vector3();

/** Tumbling solids that bounce and come to rest: clods, scrap plates or spent casings. */
export class ChunkLayer {
  readonly mesh: InstancedMesh;
  private list: Chunk[] = [];

  constructor(geometry: BufferGeometry, material: MeshStandardMaterial, private readonly max: number, private readonly bounce: number) {
    this.mesh = new InstancedMesh(geometry, material, max);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: [number, number, number], life: number, delay = 0, yaw = Math.random() * 6.28): void {
    if (this.list.length >= this.max) this.list.shift();
    const r = () => (Math.random() - 0.5) * 22;
    this.list.push({ x, y, z, vx, vy, vz, rx: r(), ry: r(), rz: r(), q: new Quaternion().setFromEuler(new Euler(0, -yaw, 0)), size: new Vector3(...size), age: -delay, life, delay });
  }

  clear(): void {
    this.list.length = 0;
  }

  update(dt: number, visible: (x: number, z: number) => boolean): void {
    let w = 0;
    let n = 0;
    for (const c of this.list) {
      c.age += dt;
      if (c.age >= c.life) continue;
      this.list[w++] = c;
      if (c.age <= 0) continue;
      const rest = Math.min(c.size.x, c.size.y, c.size.z) * 0.5;
      c.vy -= 13 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      if (c.y < rest) {
        c.y = rest;
        const still = Math.abs(c.vy) < 0.9;
        c.vy = still ? 0 : -c.vy * this.bounce;
        const f = still ? Math.exp(-9 * dt) : 0.55;
        c.vx *= f; c.vz *= f; c.rx *= f; c.ry *= f; c.rz *= f;
      }
      spin.setFromEuler(euler.set(c.rx * dt, c.ry * dt, c.rz * dt));
      c.q.premultiply(spin);
      if (!visible(c.x, c.z)) continue;
      // chunks shrink away at the very end instead of blinking out
      const k = Math.min(1, (c.life - c.age) / 0.6);
      this.mesh.setMatrixAt(n++, m4.compose(pos.set(c.x, c.y * k + (k - 1) * 0.05, c.z), c.q, scl.copy(c.size).multiplyScalar(k)));
    }
    this.list.length = w;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = n > 0;
  }
}

export function rockChunks(): ChunkLayer {
  const g = new IcosahedronGeometry(0.5, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const h = Math.sin(p.getX(i) * 91.7 + p.getY(i) * 47.3 + p.getZ(i) * 12.9);
    p.setXYZ(i, p.getX(i) * (1 + h * 0.22), p.getY(i) * (0.8 + h * 0.15), p.getZ(i) * (1 - h * 0.2));
  }
  g.computeVertexNormals();
  return new ChunkLayer(g, new MeshStandardMaterial({ color: '#3b3732', roughness: 0.95, metalness: 0, flatShading: true }), 260, 0.3);
}

export function scrapChunks(): ChunkLayer {
  const g = new CylinderGeometry(0.5, 0.42, 1, 5, 1);
  return new ChunkLayer(g, new MeshStandardMaterial({ color: '#25282d', roughness: 0.55, metalness: 0.6, flatShading: true }), 140, 0.32);
}

export function casings(): ChunkLayer {
  const g = new CylinderGeometry(0.5, 0.5, 1, 10, 1);
  g.rotateZ(Math.PI / 2);
  return new ChunkLayer(g, new MeshStandardMaterial({ color: '#7c6238', roughness: 0.35, metalness: 0.9 }), 60, 0.42);
}

/** The shell itself: an ogive with a copper driving band, nose toward +X. */
export function shellMesh(max: number): InstancedMesh {
  const L = LOOK.shell.length;
  const R = LOOK.shell.radius;
  const pts = [[0, 0], [R * 0.72, 0], [R, L * 0.12], [R * 1.08, L * 0.16], [R * 1.08, L * 0.22], [R, L * 0.25], [R, L * 0.52], [R * 0.82, L * 0.72], [R * 0.48, L * 0.9], [0, L]];
  const g = new LatheGeometry(pts.map(([a, b]) => new Vector2(a, b)), 12);
  g.rotateZ(-Math.PI / 2);
  g.translate(-L / 2, 0, 0);
  const m = new InstancedMesh(g, new MeshStandardMaterial({ color: '#5b5a55', roughness: 0.45, metalness: 0.6, emissive: new Color('#ff7a30'), emissiveIntensity: 0.05 }), max);
  m.castShadow = true;
  m.frustumCulled = false;
  m.count = 0;
  return m;
}
