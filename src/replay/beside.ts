import type { Ahead } from './ahead';
import type { Tape } from './tape';

/** `runAhead` in a worker, so that the picture stays smooth. Returns how to stop it. */
export function runBeside(tape: Tape, every: number, give: (a: Ahead) => void): () => void {
  if (typeof Worker === 'undefined') return () => {};
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<Ahead | null>) => (e.data ? give(e.data) : worker.terminate());
  worker.onerror = () => worker.terminate(); // jumps take longer without it, and still work
  worker.postMessage({ tape, every });
  return () => worker.terminate();
}
