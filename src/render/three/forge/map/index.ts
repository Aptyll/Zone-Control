import { NoColorSpace, type Scene, type WebGLRenderer } from 'three';
import { assetUrl, loadLayers, loadMap, type Layout } from './assets';
import { createBoard } from './board';
import { createTerrain, createWater } from './land';
import { shared } from './shading';

/** Harrow Quarry: the forge art set's board and surroundings. Loads in the background and appears when ready. */
export class ForgeMap {
  /** Resolves once everything is in the scene (used by the capture tool). */
  readonly ready: Promise<void>;
  loaded = false;

  constructor(private gl: WebGLRenderer, private scene: Scene) {
    this.ready = this.load().then(() => {
      this.loaded = true;
    });
    this.ready.catch((err) => console.error('forge map failed to load:', err));
  }

  private async load(): Promise<void> {
    const aniso = Math.min(8, this.gl.capabilities.getMaxAnisotropy());
    const [layout, heights, kitColor, kitData, macro, tc, td, tm, weights, light, waves] = await Promise.all([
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
    ]);
    shared.uKitColor.value = kitColor;
    shared.uKitData.value = kitData;
    shared.uMacro.value = macro;
    this.scene.add(createBoard(tc, td, tm), createTerrain(layout, heights, weights, light), createWater(layout, light, waves));
  }

  update(time: number): void {
    shared.uTime.value = time;
  }
}
