import { Matrix4, Mesh, MeshStandardMaterial, SRGBColorSpace, ShapeGeometry, Texture, TextureLoader, type BufferGeometry, type Material, type Scene } from 'three';
import { KIND, PieceLayer, join, outline, part, plan, regular, white } from '../arena/pieces';
import { ARENA } from '../arena/style';
import { forgeUrl } from '../forge/url';
import { STUDIO } from './style';

const B = ARENA.building;
const P = STUDIO.plaque;

/** A profile picture that hangs in the air. `y` is the height of its middle. `yaw` is that of a figure: a quarter turn faces the camera. */
export interface Plaque {
  /** The id of the item, such as `pic.bunker`. */
  picture: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** An octagon that stands on a flat side and reaches `r` up, down and to the sides. */
const octagon = (r: number): number[][] => regular(8, r / Math.cos(Math.PI / 8), 0.5);

/** Eight bars around an octagon, from `inner` to `outer`, with a seam at every corner. */
function ring(inner: number, outer: number, thick: number, seam: number, kind: number, color: string): BufferGeometry[] {
  const [a, b] = [octagon(inner), octagon(outer)];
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
function frame(): BufferGeometry {
  const half = P.thick / 2;
  const side = (parts: BufferGeometry[], turn: 1 | -1) => parts.map((g) => g.translate(0, half - 0.01, 0).rotateX((turn * Math.PI) / 2));
  const sign = (r: number, y: number, kind: number, color: string) => part(plan(regular(4, r), 0.05, 0.015), kind, color, [0, y, 0]);
  return join([
    part(plan(octagon(P.half - 0.05), P.thick, 0.05), KIND.Plain, B.trim).translate(0, -half, 0).rotateX(Math.PI / 2),
    ...side([
      ...ring(P.half - P.rim, P.half - 0.02, 0.05, 0.012, KIND.Plain, B.shell),
      ...ring(P.half - P.rim - 0.022, P.half - P.rim - 0.004, 0.024, 0, KIND.Paint, white),
    ], 1),
    ...side([
      ...ring(P.half - 0.2, P.half - 0.02, 0.05, 0.012, KIND.Plain, B.shell),
      ...ring(P.half * 0.52, P.half * 0.56, 0.03, 0.05, KIND.Paint, white),
      sign(0.36, 0, KIND.Plain, B.pale),
      sign(0.26, 0.03, KIND.Paint, white),
    ], -1),
  ]);
}

/** Where the picture goes. */
function face(): BufferGeometry {
  const r = P.half - P.rim - 0.02;
  const g = new ShapeGeometry(outline(octagon(r)));
  const at = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / (2 * r) + 0.5, at.getY(i) / (2 * r) + 0.5);
  return g.translate(0, 0, P.thick / 2 + 0.004);
}

/** Profile pictures as thick octagons of steel. */
export class Plaques {
  private readonly frames: PieceLayer;
  private readonly face = face();
  private readonly faces: Array<Mesh<BufferGeometry, MeshStandardMaterial>> = [];
  private readonly loader = new TextureLoader();
  private readonly pictures = new Map<string, Texture>();
  private readonly m = new Matrix4();

  constructor(private readonly scene: Scene, steel: Material) {
    this.frames = new PieceLayer(frame(), steel, P.most);
    scene.add(this.frames.mesh);
  }

  draw(list: readonly Plaque[], color: readonly number[]): void {
    this.frames.begin();
    list.forEach(({ picture, x, y, z, yaw }, i) => {
      this.m.makeRotationY(Math.PI / 2 - yaw).setPosition(x, y, z);
      this.frames.place(this.m, color, 1);
      const f = (this.faces[i] ??= this.another());
      f.visible = true;
      f.matrix.copy(this.m);
      f.matrixWorldNeedsUpdate = true;
      f.material.emissiveMap = this.load(picture);
      // the picture has its own light in it: that fades as it turns away
      f.material.emissiveIntensity = P.dim + (1 - P.dim) * Math.max(0, Math.sin(yaw));
    });
    this.faces.forEach((f, i) => i < list.length || (f.visible = false));
    this.frames.end();
  }

  private another(): Mesh<BufferGeometry, MeshStandardMaterial> {
    // black paint under glass: on top of the picture comes only what shines on it
    const mesh = new Mesh(this.face, new MeshStandardMaterial({ color: 0, emissive: '#ffffff', emissiveMap: this.load(''), roughness: P.gloss, toneMapped: false }));
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
    return mesh;
  }

  private load(picture: string): Texture {
    let t = this.pictures.get(picture);
    if (!t) {
      t = picture ? this.loader.load(forgeUrl(`pictures/${picture.slice('pic.'.length)}.webp`)) : new Texture();
      t.colorSpace = SRGBColorSpace;
      t.anisotropy = 4;
      this.pictures.set(picture, t);
    }
    return t;
  }
}
