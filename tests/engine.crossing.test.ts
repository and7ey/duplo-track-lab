import { describe, expect, it } from 'vitest';
import { solveCrossingFigureEight } from '../src/engine/crossing';

describe('closed X-crossing network', () => {
  it('builds the classic figure-eight with a measured forced fit', () => {
    const solution = solveCrossingFigureEight();
    expect(solution).not.toBeNull();
    if (!solution) return;
    expect(solution.counts.crossing).toBe(1);
    expect(solution.counts.curve).toBe(24);
    expect(solution.counts.straight).toBe(2);
    expect(solution.check.ok).toBe(true);
    expect(solution.forcedMm).toBeGreaterThan(9);
    expect(solution.forcedMm).toBeLessThan(10);
  });
});
