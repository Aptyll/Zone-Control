import { Group } from 'three';
import { SIEGE } from '../../../../config';
import { Armory } from '../skins/armory';
import { FORGE_UNITS } from '../units/style';
import { loadHowitzer, type HowitzerAsset } from './asset';
import { TankLayer, type TankPose } from './tankLayer';

interface Model {
  asset: HowitzerAsset;
  layer: TankLayer;
}

/** Howitzers of one model that can be drawn at once. */
const MOST = 256;

/** Every model a Howitzer can have, the standard one and those of special skins, and the Howitzers to draw with them. */
export class TankModels {
  readonly group = new Group();
  private standard!: Model;
  private readonly layers: TankLayer[] = [];
  private readonly armory = new Armory(async (name) => {
    await this.load();
    return this.enter(await loadHowitzer(SIEGE.turretX, name), FORGE_UNITS.calm.shapes);
  });
  private loaded: Promise<void> | null = null;
  private shift = 0;

  /** Loads the standard model. */
  load(): Promise<void> {
    return (this.loaded ??= loadHowitzer(SIEGE.turretX).then((asset) => void (this.standard = this.enter(asset))));
  }

  private enter(asset: HowitzerAsset, ownSteel?: number): Model {
    const layer = new TankLayer(asset, MOST, SIEGE.turretX, ownSteel);
    layer.lodShift = this.shift;
    this.layers.push(layer);
    this.group.add(...layer.meshes, layer.shadow);
    return { asset, layer };
  }

  /** See Armory. */
  hasSkin(skin: number): boolean {
    return this.armory.has(skin);
  }

  /** The model that a Howitzer in this skin is drawn with. */
  of(skin: number): Model {
    return this.armory.get(skin) ?? this.standard;
  }

  /** Levels of detail to leave out, for slow graphics cards. */
  get lodShift(): number {
    return this.shift;
  }
  set lodShift(n: number) {
    this.shift = n;
    for (const l of this.layers) l.lodShift = n;
  }

  begin(): void {
    for (const l of this.layers) l.begin();
  }

  add(t: TankPose): void {
    this.of(t.skin).layer.add(t);
  }

  /** As in TankLayer. */
  end(density: number, zoom: number): void {
    for (const l of this.layers) l.end(density, zoom);
  }
}
