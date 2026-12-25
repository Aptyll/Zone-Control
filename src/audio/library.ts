import type { Sound } from './dsp';
import { INSTRUMENTS, type Instrument } from './music';
import { SOUND_NAMES, recipe } from './recipes';

/** One thing to synthesize: a take of a sound, or a note of an instrument. */
export type Job = { kind: 'sound'; key: string; make: () => Sound } | { kind: 'note'; key: string; make: () => Sound };

export const soundKey = (name: string, take: number): string => `${name}:${take}`;
export const noteKey = (instrument: Instrument, note: number): string => `${instrument}:${note}`;

/** Clicks come first because the player hears those first, then the rest of the sounds, then the music. */
export function jobs(): Job[] {
  const small = ['click', 'select', 'order', 'orderAttack', 'error', 'begin'];
  const names = [...SOUND_NAMES].sort((a, b) => Number(small.includes(b)) - Number(small.includes(a)));
  return [
    ...names.flatMap((name, i) => Array.from({ length: recipe(name).takes ?? 1 }, (_, take): Job => ({ kind: 'sound', key: soundKey(name, take), make: () => recipe(name).make(i * 101 + take * 7 + 1) }))),
    ...(Object.keys(INSTRUMENTS) as Instrument[]).flatMap((inst) => Object.entries(INSTRUMENTS[inst].notes).map(([n, make]): Job => ({ kind: 'note', key: noteKey(inst, Number(n)), make }))),
  ];
}
