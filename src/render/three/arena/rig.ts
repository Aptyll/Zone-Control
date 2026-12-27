import {
  BufferAttribute, DataTexture, FloatType, Matrix4, MeshDepthMaterial, NearestFilter, RGBADepthPacking, RGBAFormat, Vector3,
  type BufferGeometry, type MeshStandardMaterial, type Texture,
} from 'three';
import type { Blueprint, Slot } from './blueprint';
import { refine, shade, shadowBy } from './closeup';
import { PieceLayer, join, pieceMaterial } from './pieces';

const IDENTITY = new Matrix4();
/** Moves each vertex with its piece. A row of the texture is one building, three texels are one piece. */
const HEAD = /* glsl */ `
  attribute float aPiece; attribute vec4 iInfo;
  uniform sampler2D uRig;
  mat4 rigOf() {
    int x = int(aPiece + 0.5) * 3, y = int(iInfo.w + 0.5);
    vec4 a = texelFetch(uRig, ivec2(x, y), 0), b = texelFetch(uRig, ivec2(x + 1, y), 0), c = texelFetch(uRig, ivec2(x + 2, y), 0);
    return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
  }`;

/** Where a piece sits in the finished building. */
export function restOf(plan: Blueprint, slot: Slot, out: Matrix4): Matrix4 {
  const [x, y, z] = plan.pieces[slot.name].pivot;
  return out.makeRotationY(slot.yaw ?? 0).multiply(new Matrix4().makeTranslation(x + (slot.x ?? 0), y, z));
}

/**
 * All buildings of one type in one draw call, whole or in pieces. A whole building costs nothing extra. One with moving
 * parts, going up or coming down has its own row of piece positions in a small texture.
 */
export class RigLayer extends PieceLayer {
  private data: Float32Array;
  private rows: DataTexture;
  private width: number;
  private used = 1;
  private m = new Matrix4();

  constructor(private plan: Blueprint, private symbols: Texture, capacity: number) {
    const width = plan.order.length * 3;
    const data = new Float32Array(width * (capacity + 1) * 4);
    const rows = new DataTexture(data, width, capacity + 1, RGBAFormat, FloatType);
    rows.minFilter = rows.magFilter = NearestFilter;
    super(RigLayer.geometry(plan), RigLayer.material(symbols, rows, true), capacity);
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
    depth.onBeforeCompile = (s) => {
      s.uniforms.uRig = { value: rows };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${HEAD}`)
        .replace('#include <begin_vertex>', 'vec3 transformed = (rigOf() * vec4(position, 1.0)).xyz;');
    };
    depth.customProgramCacheKey = () => 'arena-rig-depth';
    this.mesh.customDepthMaterial = depth;
    this.width = width;
    this.data = data;
    this.rows = rows;
    // row 0 is the finished building
    plan.order.forEach((slot, i) => this.write(0, i, restOf(plan, slot, this.m)));
    rows.needsUpdate = true;
  }

  private static geometry(plan: Blueprint, close = false): BufferGeometry {
    const fine: Record<string, BufferGeometry> = {};
    return join(plan.order.map((slot, i) => {
      const { pivot, make } = plan.pieces[slot.name];
      const g = (close ? (fine[slot.name] ??= refine(make(true))).clone() : make()).translate(-pivot[0], -pivot[1], -pivot[2]);
      return g.setAttribute('aPiece', new BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(i), 1));
    }));
  }

  private static material(symbols: Texture, rows: DataTexture, close: boolean): MeshStandardMaterial {
    const m = pieceMaterial(symbols, close);
    const own = m.onBeforeCompile;
    m.onBeforeCompile = (s, gl) => {
      own.call(m, s, gl);
      s.uniforms.uRig = { value: rows };
      s.vertexShader = s.vertexShader
        .replace('attribute vec4 iInfo;', '')
        .replace('#include <common>', `#include <common>\n${HEAD}`)
        .replace('#include <beginnormal_vertex>', 'mat4 rig = rigOf();\nvec3 objectNormal = mat3(rig) * normal;')
        .replace('#include <begin_vertex>', 'vec3 transformed = (rig * vec4(position, 1.0)).xyz;');
    };
    m.customProgramCacheKey = () => 'arena-rig';
    return m;
  }

  /** The same pieces for a look from close by. They are shaded as they stand in the finished building. */
  closeUp(): BufferGeometry {
    const g = RigLayer.geometry(this.plan, true), whole = g.clone();
    const at = whole.getAttribute('position'), n = whole.getAttribute('normal'), piece = g.getAttribute('aPiece');
    const rest = this.plan.order.map((slot) => restOf(this.plan, slot, new Matrix4()));
    const v = new Vector3();
    for (let i = 0; i < at.count; i++) {
      const m = rest[piece.getX(i)];
      at.setXYZ(i, ...v.fromBufferAttribute(at, i).applyMatrix4(m).toArray());
      n.setXYZ(i, ...v.fromBufferAttribute(n, i).transformDirection(m).toArray());
    }
    return shadowBy(g.setAttribute('aShade', shade(whole).getAttribute('aShade')), RigLayer.geometry(this.plan));
  }

  /** Another material for the same buildings, for a layer that shows them in its own way. */
  paint(): MeshStandardMaterial {
    return RigLayer.material(this.symbols, this.rows, false);
  }

  begin(): void {
    super.begin();
    this.used = 1;
  }

  /** Gives the building added last its own piece positions, starting from the finished ones. */
  private own(): number {
    const row = this.used++;
    this.data.copyWithin(row * this.width * 4, 0, this.width * 4);
    this.info.array[(this.n - 1) * 4 + 3] = row;
    return row;
  }

  /** Moves one piece of the building added last, in the building's own space. The first call per building passes `fresh`. */
  pose(piece: string, matrix: Matrix4, fresh = true): void {
    if (this.full) return;
    const row = fresh ? this.own() : this.used - 1;
    this.write(row, this.plan.order.findIndex((q) => q.name === piece), matrix);
  }

  /** Adds a building in pieces: none show until `piece` puts them somewhere in the world. */
  open(col: readonly number[], tone: number, symbol: number, slits: number): void {
    this.place(IDENTITY, col, tone, symbol, 0, slits);
    if (this.full) return;
    const row = this.own();
    this.data.fill(0, row * this.width * 4, (row + 1) * this.width * 4);
  }

  piece(index: number, matrix: Matrix4): void {
    if (!this.full) this.write(this.used - 1, index, matrix);
  }

  private write(row: number, index: number, { elements: e }: Matrix4): void {
    this.data.set([e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]], (row * this.width + index * 3) * 4);
  }

  end(): void {
    super.end();
    if (this.used > 1) this.rows.needsUpdate = true;
  }
}
