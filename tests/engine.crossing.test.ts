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

import { generateLayout } from '../src/domain/generate';
import { checkLayout } from '../src/domain/verify';

describe('crossing UI start port', () => {
  it('returns startEntry a and does not throw in checkLayout', () => {
    const result = generateLayout({
      inventory: {
        straight: 50,
        curve: 50,
        switch: 50,
        level: 50,
        crossing: 4,
        bridge: 2,
      },
      fraction: 1,
      seed: 1,
      generalOnly: true,
      forceCrossing: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.counts.crossing).toBe(1);
    expect(result.layout.startEntry).toBe('a');
    expect(() =>
      checkLayout(result.layout.pieces, result.layout.joints, {
        piece: 0,
        entry: result.layout.startEntry,
      }),
    ).not.toThrow();
  });
});
