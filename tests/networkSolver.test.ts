import { describe, expect, it } from 'vitest';
import { solveNetwork } from '../src/domain/networkSolver';
import { generateLayout } from '../src/domain/generate';
import type { Inventory } from '../src/domain/types';

const big: Inventory = {
  straight: 50,
  curve: 50,
  switch: 50,
  level: 50,
  crossing: 0,
  bridge: 2,
};

describe('rewrite network solver', () => {
  it('returns valid networks with maximum switches and varied shapes', () => {
    const shapes = new Set<string>();
    const fingerprints = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) {
      const sol = solveNetwork({
        inventory: big,
        target: 208,
        seed,
        attempts: 40,
        timeBudgetMs: 2500,
      });
      expect(sol, `seed ${seed}`).not.toBeNull();
      if (!sol) continue;
      expect(sol.check.ok, `check ${seed}`).toBe(true);
      expect(sol.counts.switch).toBe(18);
      expect(sol.counts.curve).toBe(48);
      expect(sol.pieces.length).toBeGreaterThan(50);
      shapes.add(sol.shape);
      fingerprints.add(sol.fingerprint);
    }
    expect(shapes.size).toBeGreaterThanOrEqual(3);
    expect(fingerprints.size).toBeGreaterThanOrEqual(3);
  }, 60000);

  it('works on a smaller switch collection', () => {
    const sol = solveNetwork({
      inventory: {
        straight: 20,
        curve: 20,
        switch: 10,
        level: 0,
        crossing: 0,
        bridge: 1,
      },
      target: 44,
      seed: 9,
      attempts: 40,
      timeBudgetMs: 2500,
    });
    expect(sol).not.toBeNull();
    if (!sol) return;
    expect(sol.counts.switch).toBeGreaterThan(0);
    expect(sol.check.ok).toBe(true);
  }, 30000);

  it('is used by the generator for a large set', () => {
    const result = generateLayout({
      inventory: big,
      fraction: 1,
      seed: 500,
      attempts: 200,
      useSolver: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.source).toBe('solver');
    expect(result.layout.counts.switch).toBeGreaterThanOrEqual(8);
    expect(result.check.ok).toBe(true);
  }, 30000);
});
