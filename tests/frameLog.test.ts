import { describe, expect, it } from 'vitest';
import { FrameLog } from '../src/perf/frameLog';

describe('frame log', () => {
  it('sums up a mostly smooth match with a few stutters', () => {
    const log = new FrameLog();
    for (let i = 0; i < 980; i++) log.add(16.6, 5, 2);
    for (let i = 0; i < 20; i++) log.add(80, 60, 50);
    const s = log.summary();
    expect(s.frames).toBe(1000);
    expect(s.median).toBeCloseTo(16.75, 2);
    expect(s.p95).toBeCloseTo(16.75, 2);
    expect(s.p99).toBeCloseTo(80, 0);
    expect(s.worst).toBe(80);
    expect(s.slow).toBe(20);
    expect(s.fps).toBeCloseTo(1000 / (0.98 * 16.6 + 0.02 * 80), 3);
  });

  it('ignores the gap after a hidden tab', () => {
    const log = new FrameLog();
    log.add(16, 5, 2);
    log.add(60000, 5, 2);
    expect(log.summary().worst).toBe(16);
  });

  it('starts over when cleared', () => {
    const log = new FrameLog();
    log.add(16, 5, 2);
    log.clear();
    expect(log.summary().frames).toBe(0);
    expect(log.summary().fps).toBe(0);
  });
});
