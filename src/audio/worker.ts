import type { Sound } from './dsp';
import { jobs } from './library';

/** Synthesizes everything away from the game's own thread, so loading never stutters. */
const post = self.postMessage.bind(self) as (msg: { key: string; sound: Sound }, transfer: Transferable[]) => void;
for (const job of jobs()) {
  const sound = job.make();
  post({ key: job.key, sound }, sound.channels.map((c) => c.buffer as ArrayBuffer));
}
self.close();
