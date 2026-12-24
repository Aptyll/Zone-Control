import { UT } from '../../../../config';

/** Every look and feel number of the forge units. Shapes and paint live in art/forge/units (Blender). */
export const FORGE_UNITS = {
  types: [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper, UT.Builder] as number[],
  files: { [UT.Trooper]: 'trooper', [UT.Raider]: 'raider', [UT.Brute]: 'brute', [UT.Sniper]: 'sniper', [UT.Builder]: 'builder' } as Record<number, string>,
  /** Models are built at 1 unit = 1 world unit. This scales all of them together. */
  scale: 1.0,
  /** On top of `scale`. There is one Builder per player, so it stands a little taller to be findable. */
  typeScale: { [UT.Builder]: 1.3 } as Record<number, number>,
  /** Device pixels per world unit at which each level of detail starts (lod0, lod1; below that lod2). */
  lodPixels: [38, 11],
  /** Visible triangles allowed before a coarser level is used, whatever the zoom. */
  triangleBudget: 2_400_000,
  /** How strongly paint takes the team color, and how much far zoom exaggerates it. */
  teamGain: 1.0,
  teamGainFar: 1.5,
  /** 1 keeps the pure team color, 0 is grey. */
  saturation: 1.0,
  /** Brightness of surfaces seen edge-on. Lower gives a darker outline around each body. */
  edgeShade: 0.35,
  /**
   * Zoomed out, bodies are only a few pixels and their shading averages to a dark smudge. These fade in
   * between two zoom levels (device pixels per world unit): paint and metal brighten in their own color.
   */
  far: { from: 26, to: 9, paint: 0.5, metal: 0.16, edgeShade: 0.85 },
  /**
   * On the whole board a figure is a few pixels, so its bare metal turns to the team color as well. This is what
   * makes armies stand out there; nothing glows. It starts below normal play zoom, so close units keep their metal.
   * `from` and `to` are zoom levels (screen pixels per world unit), `metal` is how bright metal gets next to paint.
   */
  farTint: { from: 12, to: 7, amount: 0.7, metal: 0.45 },
  /** Random brightness difference between units, as a fraction. */
  variation: 0.1,
  envIntensity: 1.0,

  /** Turning speed toward the simulation's facing, per second (exponential). */
  turnRate: 13,
  /** Blend speed between idle, run and fire, per second (exponential). */
  blendRate: 11,
  /** World units per second under which a unit counts as standing. */
  walkSpeed: 0.55,
  /** Seconds a unit keeps its weapon up after its last shot. */
  aimHold: 1.6,
  /** World units from the sim's launch point to the visible muzzle; tracer tails stop there. */
  tracerGap: 0.35,

  corpse: { lie: 5, sink: 1.6, depth: 0.7, max: 260, darken: 0.55 },
  hitFlash: { seconds: 0.07, strength: 0.035 },

  muzzle: {
    [UT.Trooper]: { shots: [0, 0.26], color: '#ffd08a', length: 0.75, width: 0.2 },
    [UT.Raider]: { shots: [0, 0.16, 0.32], color: '#ffb46a', length: 0.55, width: 0.16 },
    [UT.Brute]: { shots: [0], color: '#b8e6ff', length: 1.0, width: 0.42 },
    [UT.Sniper]: { shots: [0], color: '#ffe3c2', length: 1.7, width: 0.2 },
    [UT.Builder]: { shots: [], color: '#ffd27a', length: 0, width: 0 },
  } as Record<number, { shots: number[]; color: string; length: number; width: number }>,
  muzzleSeconds: 0.06,
  jet: { color: '#ff9a4a', core: '#ffe6c0', length: 0.95, width: 0.17, idle: 0.12 },
};

/** Share of the team color that bare metal takes at a zoom level. */
export function farTint(zoom: number): number {
  const t = FORGE_UNITS.farTint;
  return t.amount * Math.max(0, Math.min(1, (t.from - zoom) / (t.from - t.to)));
}
