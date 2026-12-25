import { Matrix4, Mesh, MeshStandardMaterial, SRGBColorSpace, ShapeGeometry, Texture, TextureLoader, type BufferGeometry, type Material, type Scene } from 'three';
import { artOf } from '../../../collection/catalog';
import { KIND, PieceLayer, join, outline, part, plan, regular, white } from '../arena/pieces';
import { ARENA } from '../arena/style';
import { forgeUrl } from '../forge/url';
import { STUDIO } from './style';

const B = ARENA.building;
const P = STUDIO.plaque;

/** A profile picture or a background that hangs in the air. `y` is the height of its middle. `yaw` is that of a figure: a quarter turn faces the camera. */
export interface Plaque {
  /** The id of the item, such as `pic.bunker` or `bg.storm`. */
  picture: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** A rectangle without its corners: half its width and height, and how much of each corner is cut off. */
type Cut = readonly [w: number, h: number, cut: number];
const EVEN = 2 - Math.SQRT2; // with this much of its half width, a square turns into an even octagon
const SQUARE: Cut = [P.half, P.half, P.half * EVEN];
const WIDE: Cut = [...STUDIO.wide.half, STUDIO.wide.cut];
const isWide = (picture: string): boolean => picture.startsWith('bg.');

/** Half the width of a plaque. */
export const halfWidth = (picture: string): number => (isWide(picture) ? WIDE : SQUARE)[0];

/** Its eight corners, `inset` further in on every side. */
function corners([w, h, cut]: Cut, inset: number): number[][] {
  const [x, y, c] = [w - inset, h - inset, cut - inset * EVEN];
  return [[x, y - c], [x - c, y], [c - x, y], [-x, y - c], [-x, c - y], [c - x, -y], [x - c, -y], [x, c - y]];
}

/** Eight bars around a plaque, from one distance to its edge to another, with a seam at every corner. */
function ring(size: Cut, inner: number, outer: number, thick: number, seam: number, kind: number, color: string): BufferGeometry[] {
  const [a, b] = [corners(size, inner), corners(size, outer)];
  return a.map((p, i) => {
    const next = (i + 1) % 8;
    const [q, r, s] = [a[next], b[next], b[i]];
    // cut a little off both ends
    const k = seam / Math.hypot(q[0] - p[0], q[1] - p[1]);
    const along = (from: number[], to: number[]) => [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
    return part(plan([along(p, q), along(q, p), along(r, s), along(s, r)], thick, Math.min(0.015, thick / 3)), kind, color);
  });
}

/** The steel around a picture, facing the camera, with its middle at the origin. The back has the sign of the crates. */
function frame(size: Cut): BufferGeometry {
  const half = P.thick / 2;
  const side = (parts: BufferGeometry[], turn: 1 | -1) => parts.map((g) => g.translate(0, half - 0.01, 0).rotateX((turn * Math.PI) / 2));
  const sign = (r: number, y: number, kind: number, color: string) => part(plan(regular(4, r), 0.05, 0.015), kind, color, [0, y, 0]);
  return join([
    part(plan(corners(size, 0.05), P.thick, 0.05), KIND.Plain, B.trim).translate(0, -half, 0).rotateX(Math.PI / 2),
    ...side([
      ...ring(size, P.rim, 0.02, 0.05, 0.012, KIND.Plain, B.shell),
      ...ring(size, P.rim + 0.022, P.rim + 0.004, 0.024, 0, KIND.Paint, white),
    ], 1),
    ...side([
      ...ring(size, 0.2, 0.02, 0.05, 0.012, KIND.Plain, B.shell),
      ...ring(size, size[1] * 0.48, size[1] * 0.44, 0.03, 0.05, KIND.Paint, white),
      sign(0.36, 0, KIND.Plain, B.pale),
      sign(0.26, 0.03, KIND.Paint, white),
    ], -1),
  ]);
}

/** Where the picture goes. */
function face(size: Cut): BufferGeometry {
  const inset = P.rim + 0.02;
  const [w, h] = [size[0] - inset, size[1] - inset];
  const g = new ShapeGeometry(outline(corners(size, inset)));
  const at = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / (2 * w) + 0.5, at.getY(i) / (2 * h) + 0.5);
  return g.translate(0, 0, P.thick / 2 + 0.004);
}

/** Profile pictures as thick octagons of steel, and backgrounds as wide ones. */
export class Plaques {
  private readonly square: PieceLayer;
  private readonly wide: PieceLayer;
  private readonly squareFace = face(SQUARE);
  private readonly wideFace = face(WIDE);
  private readonly faces: Array<Mesh<BufferGeometry, MeshStandardMaterial>> = [];
  private readonly loader = new TextureLoader();
  private readonly pictures = new Map<string, Texture>();
  private readonly m = new Matrix4();

  constructor(private readonly scene: Scene, steel: Material) {
    this.square = new PieceLayer(frame(SQUARE), steel, P.most);
    this.wide = new PieceLayer(frame(WIDE), steel, P.most);
    scene.add(this.square.mesh, this.wide.mesh);
  }

  draw(list: readonly Plaque[], color: readonly number[]): void {
    this.square.begin();
    this.wide.begin();
    list.forEach(({ picture, x, y, z, yaw }, i) => {
      this.m.makeRotationY(Math.PI / 2 - yaw).setPosition(x, y, z);
      const wide = isWide(picture);
      (wide ? this.wide : this.square).place(this.m, color, 1);
      const f = (this.faces[i] ??= this.another());
      f.geometry = wide ? this.wideFace : this.squareFace;
      f.visible = true;
      f.matrix.copy(this.m);
      f.matrixWorldNeedsUpdate = true;
      f.material.emissiveMap = this.load(picture);
      // the picture has its own light in it: that fades as it turns away
      f.material.emissiveIntensity = P.dim + (1 - P.dim) * Math.max(0, Math.sin(yaw));
    });
    this.faces.forEach((f, i) => i < list.length || (f.visible = false));
    this.square.end();
    this.wide.end();
  }

  private another(): Mesh<BufferGeometry, MeshStandardMaterial> {
    // black paint under glass: on top of the picture comes only what shines on it
    const mesh = new Mesh(this.squareFace, new MeshStandardMaterial({ color: 0, emissive: '#ffffff', emissiveMap: this.load(''), roughness: P.gloss, toneMapped: false }));
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
    return mesh;
  }

  private load(picture: string): Texture {
    let t = this.pictures.get(picture);
    if (!t) {
      t = picture ? this.loader.load(forgeUrl(artOf(picture))) : new Texture();
      t.colorSpace = SRGBColorSpace;
      t.anisotropy = 4;
      this.pictures.set(picture, t);
    }
    return t;
  }
}
