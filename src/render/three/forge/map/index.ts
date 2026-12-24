import { NoColorSpace, SRGBColorSpace, type Scene, type WebGLRenderer } from 'three';
import { MAP, ST, TILE } from '../../../../config';
import { bayAt, bayRect } from '../../../../sim/map';
import type { Camera } from '../../../camera';
import { STYLE3D } from '../../style';
import { assetUrl, loadLayers, loadMap, type Layout, type Spot } from './assets';
import { createBoard } from './board';
import { KitLayer, Scatter, kitMaterial, loadKit, pineMaterials, tuftMaterial } from './kit';
import { createTerrain, createWater } from './land';
import { shared } from './shading';
import { YARD_MODELS, yardSpots } from './yard';

const STRUCT_MODEL: Record<number, string> = { [ST.Bunker]: 'bunker', [ST.Depot]: 'depot', [ST.Sensor]: 'sensor', [ST.Shield]: 'shield', [ST.Turret]: 'shield', [ST.GunSite]: 'depot' }; // the last two have no quarry model

/** Harrow Quarry: the forge art set's board, structures and surroundings. Loads in the background and appears when ready. */
export class ForgeMap {
  /** Resolves once everything is in the scene (used by the capture tool). */
  readonly ready: Promise<void>;
  loaded = false;

  private scatters: Scatter[] = [];
  private live = new Map<string, KitLayer>();
  private last = '';

  /** `team` holds the four player colors in linear RGB. */
  constructor(private gl: WebGLRenderer, private scene: Scene, private team: ReadonlyArray<readonly number[]>) {
    this.ready = this.load().then(() => {
      this.loaded = true;
    });
    this.ready.catch((err) => console.error('forge map failed to load:', err));
  }

  private async load(): Promise<void> {
    const aniso = Math.min(8, this.gl.capabilities.getMaxAnisotropy());
    const [layout, heights, kitColor, kitData, macro, tc, td, tm, weights, light, waves, tall, frond, kit, nature, walls] = await Promise.all([
      fetch(assetUrl('layout.json')).then((r) => r.json() as Promise<Layout>),
      fetch(assetUrl('terrain.bin')).then((r) => r.arrayBuffer()).then((b) => new Int16Array(b)),
      loadLayers('kit_color.webp', true, true, aniso),
      loadLayers('kit_data.webp', false, true, aniso),
      loadMap('macro.webp', NoColorSpace, false),
      loadLayers('tiles_color.webp', true, false, aniso),
      loadLayers('tiles_data.webp', false, false, aniso),
      loadLayers('tiles_mask.webp', false, false, aniso),
      loadMap('terrain_map.webp', NoColorSpace, false),
      loadMap('terrain_light.webp', NoColorSpace, false),
      loadMap('water.webp', NoColorSpace, true),
      loadMap('terrain_tall.webp', NoColorSpace, false),
      loadMap('frond.png', SRGBColorSpace, false),
      loadKit('kit'),
      loadKit('nature'),
      loadKit('walls'),
    ]);
    shared.uKitColor.value = kitColor;
    shared.uKitData.value = kitData;
    shared.uMacro.value = macro;
    shared.uWeights.value = weights;
    this.scene.add(createBoard(tc, td, tm), createTerrain(layout, heights, light), createWater(layout, light, waves, tall, STYLE3D.pitchDeg));

    const mat = kitMaterial(layout);
    const line = (v: number) => Math.max(0, layout.lines.findIndex((l) => l >= v));
    const ground = (x: number, z: number) => heights[line(z) * layout.lines.length + line(x)] / 100;
    const pick = (set: typeof kit, prefix: string, n: number) => Array.from({ length: n }, (_, i) => set.get(prefix + i)!);
    const pine = pineMaterials(frond);
    this.scatters = [
      new Scatter(wallSpots(), [kit.get('wall')!], mat, 26),
      new Scatter(layout.boulders, pick(nature, 'boulder', 3), mat, 6, { squash: 0.4, far: pick(nature, 'far_boulder', 3) }),
      new Scatter(layout.trees, pick(nature, 'pine', 3), pine.main, 16, { depth: pine.depth, far: pick(nature, 'far_pine', 3) }),
      new Scatter(layout.tufts, pick(nature, 'tuft', 1), tuftMaterial(), 3, { minZoom: 8 }),
      ...YARD_MODELS.map((m) => new Scatter(yardSpots(m, ground), [kit.get(m)!], mat, 34)),
    ];
    for (const s of this.scatters) for (const l of s.layers) this.scene.add(l.mesh);

    // bays never move, but carry their owner's color
    const bays = new KitLayer(kit.get('bay')!, mat, 4);
    bays.begin();
    if (MAP.bayTiles > 0) {
      // the model is the bottom-left bay; the others are quarter turns of it
      for (let p = 0; p < 4; p++) {
        const [x0, y0, x1, y1] = bayRect(p);
        const s = (x1 - x0) / 25;
        bays.add((x0 + x1) / 2, 0, (y0 + y1) / 2, s, 1, s, [0, Math.PI / 2, Math.PI, -Math.PI / 2][p], this.team[p]);
      }
    }
    bays.end();
    const rock = new KitLayer(walls.get('walls')!, mat, 1);
    rock.begin();
    rock.add(0, 0, 0, 1, 1, 1, 0);
    rock.end();
    const tower = new KitLayer(kit.get('tower')!, mat, 1);
    tower.begin();
    tower.add(MAP.size / 2, 0, MAP.size / 2, 1, 1, 1, 0);
    tower.end();
    this.scene.add(rock.mesh, bays.mesh, tower.mesh);

    for (const [name, cap] of [['bunker', 64], ['depot', 96], ['sensor', 64], ['sensor_head', 64], ['shield', 64], ['crystal0', 64], ['crystal1', 64], ['crystal2', 16]] as const) {
      const l = new KitLayer(kit.get(name)!, mat, cap);
      this.live.set(name, l);
      this.scene.add(l.mesh);
    }
  }

  /** Start of a frame: call before addStructure and addCrystal. */
  begin(): void {
    for (const l of this.live.values()) l.begin();
  }

  /** `rise` is construction progress 0..1: the building comes up out of its foundation. */
  addStructure(type: number, x: number, z: number, _half: number, col: readonly number[], tone: number, rise: number, time: number): void {
    const name = STRUCT_MODEL[type];
    const h = 0.12 + 0.88 * rise;
    this.live.get(name)!.add(x, 0, z, 1, h, 1, 0, col, tone);
    if (type === ST.Sensor && rise >= 1) this.live.get('sensor_head')!.add(x, 2.38, z, 1, 1, 1, time * 0.7, col, tone);
  }

  /** Height of a structure's roof, where signs and spawn rings sit. */
  roof(type: number, _half: number): number {
    return type === ST.Bunker ? 2.14 : (this.live.get(STRUCT_MODEL[type])!.mesh.geometry.userData.top as number) ?? 2;
  }

  addCrystal(kind: number, x: number, z: number, col: readonly number[], glow: number): void {
    this.live.get(`crystal${kind}`)!.add(x, 0, z, 1, 1, 1, x * 1.7 + z, col, glow);
  }

  end(time: number, cam: Camera): void {
    shared.uTime.value = time;
    for (const l of this.live.values()) l.end();
    const b = cam.bounds();
    const key = `${b.x0.toFixed(1)},${b.y0.toFixed(1)},${b.x1.toFixed(1)},${b.y1.toFixed(1)}`;
    if (this.loaded && key !== this.last) {
      this.last = key;
      for (const s of this.scatters) s.refill(b, cam.zoom);
    }
  }
}

/** Retaining wall panels under every board edge that does not face a bay. */
function wallSpots(): Spot[] {
  const out: Spot[] = [];
  const n = MAP.tiles;
  for (let i = 0; i < n; i++) {
    const c = (i + 0.5) * TILE;
    const add = (tx: number, tz: number, x: number, z: number, yaw: number) => {
      if (bayAt(tx, tz) < 0) out.push([x, 0, z, 1, yaw, 0, (i * 0.31) % 1]);
    };
    add(c, MAP.size - 1, c, MAP.size, 0);
    add(MAP.size - 1, c, MAP.size, c, -Math.PI / 2);
    add(c, 1, c, 0, Math.PI);
    add(1, c, 0, c, Math.PI / 2);
  }
  return out;
}
