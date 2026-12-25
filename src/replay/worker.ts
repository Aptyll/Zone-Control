import { runAhead } from './ahead';
import type { Tape } from './tape';

self.onmessage = (e: MessageEvent<{ tape: Tape; every: number }>) => {
  runAhead(e.data.tape, e.data.every, (a) => self.postMessage(a));
  self.postMessage(null);
};
