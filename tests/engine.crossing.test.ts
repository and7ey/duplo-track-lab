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
  }, 30000);
});

import { solveCrossingNetworks } from '../src/engine/crossing';
import { simulateExact } from '../src/engine/simulate';
import { validateExactLayout } from '../src/engine/validate';

describe('many closed crossing networks', () => {
  const inventory = {
    straight: 50,
    curve: 50,
    switch: 0,
    level: 0,
    crossing: 2,
    bridge: 0,
  };

  it('generates distinct validated figure-eights with simulator coverage', () => {
    const solutions = solveCrossingNetworks(inventory, {
      maxResults: 20,
      maxDepth: 16,
      maxGap: 5,
      timeMs: 5000,
      seed: 7,
    });
    expect(solutions.length).toBeGreaterThanOrEqual(20);
    const fingerprints = new Set(solutions.map((s) => s.fingerprint));
    expect(fingerprints.size).toBe(solutions.length);
    for (const solution of solutions) {
      expect(solution.counts.crossing).toBe(1);
      expect(solution.counts.curve).toBeGreaterThanOrEqual(24);
      expect(solution.counts.straight).toBeGreaterThanOrEqual(2);
      expect(solution.forcedMm).toBeCloseTo(9.19, 1);
      expect(solution.check.ok).toBe(true);
      const sim = simulateExact(solution.exact);
      expect(sim.ok).toBe(true);
      expect(sim.coveredPieces).toBe(sim.totalPieces);
      const strict = validateExactLayout(solution.exact);
      expect(strict.ok).toBe(false);
      expect(strict.errors).toHaveLength(2);
      expect(strict.openPorts).toEqual([]);
      const relaxed = validateExactLayout(solution.exact, { maxGap: 5 });
      expect(relaxed.ok).toBe(true);
      expect(relaxed.forcedJoints).toBe(2);
    }
  }, 30000);

  it('has no zero-gap closure for this crossing geometry', () => {
    const exact = solveCrossingNetworks(inventory, {
      maxResults: 1,
      maxDepth: 16,
      maxGap: 0,
      timeMs: 5000,
      seed: 1,
    });
    expect(exact).toEqual([]);
  });
});
