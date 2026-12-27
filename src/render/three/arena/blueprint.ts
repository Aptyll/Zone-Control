import type { BufferGeometry } from 'three';
import { rnd } from '../combat/kit';

/** One loose piece in its place: turned round the building by `yaw`, or moved sideways by `x`. */
export interface Slot {
  name: string;
  yaw?: number;
  x?: number;
  /** Share of the build at which it has landed. 0 is there from the start. */
  lands: number;
  /** Comes in from the side instead of from above: -1 left, 1 right. */
  slides?: number;
}

/** How a loose piece ends up when the building comes down. */
export interface Drop {
  /** Shift from its place: sideways, up, away from the middle. */
  to: [number, number, number];
  turn: [number, number, number];
  hop?: number;
  /** Seconds it takes, and how much later than the blast it starts. */
  time?: number;
  delay?: number;
}

export type Spot = readonly [x: number, y: number, z: number];

/** A burnt hole: turns of 45 degrees round the building, distance, height, lean of the surface, size. */
export type Scar = readonly [turn: number, r: number, y: number, lean: number, size: number];

/** What it takes to put a building together, hurt it and take it apart. Everything is in the units its model was made in. */
export interface Blueprint {
  /** Half the footprint the model was made for. It is drawn scaled to the real one. */
  half: number;
  /** Top of the roof, where health bars sit. */
  roof: number;
  /** Loose pieces, each modeled around its `pivot`, the point it turns on, on the side that faces +z. `close` asks for more detail, if there is any. */
  pieces: Record<string, { pivot: Spot; make: (close?: boolean) => BufferGeometry }>;
  /** Pieces in the order they are put on. */
  order: Slot[];
  /** Where smoke and flames come out. Smoke starts at the back so it drifts off the roof. */
  vents: Spot[];
  fires: Spot[];
  /** Holes from the second stage of damage on, then the ones added in the last. */
  scars: [Scar[], Scar[]];
  /** The same for a look from close by, where a hole has to lie flat on the armor. */
  scarsClose?: [Scar[], Scar[]];
  /** `i` counts the pieces that were standing. */
  drop: (slot: Slot, i: number) => Drop;
}

export const flip = (): number => (Math.random() < 0.5 ? -1 : 1);

/** A wall that falls on its face, outside the foundation. `over` is how far it has to turn for that. */
export const faceDown = (over: number): Drop => ({ to: [rnd(-0.4, 0.4), 0.05, rnd(0.1, 0.7)], turn: [over + rnd(-0.1, 0.1), rnd(-0.6, 0.6), rnd(-0.15, 0.15)] });

/** A post or strut that is thrown clear, or that drops where it stood. `sink` brings its middle down to the floor. */
export const tumble = (sink: number, far: boolean): Drop => ({
  to: [rnd(-0.7, 0.7), -sink, far ? rnd(0.5, 1.7) : rnd(-0.9, -0.2)],
  turn: [rnd(-0.35, 0.35), rnd(-1.4, 1.4), flip() * rnd(1.2, 1.7)],
  hop: far ? rnd(0.9, 2) : 0.3,
});
