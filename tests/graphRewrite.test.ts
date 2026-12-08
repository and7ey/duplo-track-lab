import { describe, expect, it } from 'vitest';
import { solveGraphRewrite } from '../src/domain/graphRewrite';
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

describe('incremental graph rewrite', () => {
  it('builds a closed base with many straight runs and lenses', () => {
    const solutions = solveGraphRewrite(big, 1, 4000);
    expect(solutions.length).toBeGreaterThan(0);
    const solution = solutions[0];
    expect(solution.lenses).toBeGreaterThanOrEqual(4);
    expect(solution.counts.switch).toBeGreaterThanOrEqual(8);
    expect(solution.counts.straight).toBeGreaterThan(0);
    expect(solution.counts.curve).toBeGreaterThan(0);
    expect(solution.counts.level).toBeGreaterThanOrEqual(1);
    expect(solution.counts.bridge).toBeGreaterThanOrEqual(1);
    expect(solution.check.ok).toBe(true);
  });

  it('is still used for inventories that cannot fit a wye tree', () => {
    const result = generateLayout({
      inventory: { ...big, switch: 10 },
      fraction: 1,
      seed: 1,
      generalOnly: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.solverKind).toBe('graph');
    expect(result.layout.source).toBe('solver');
    expect(result.layout.nameKey).toBe('switchWeb');
    expect(result.layout.counts.switch).toBeGreaterThanOrEqual(6);
    expect(result.layout.counts.level).toBeGreaterThanOrEqual(1);
    expect(result.layout.counts.bridge).toBeGreaterThanOrEqual(1);
    expect(result.layout.total).toBeGreaterThan(40);
    expect(result.check.ok).toBe(true);
  }, 30000);

  it('varies the base length instead of repeating one graph', () => {
    const avoid = new Set<string>();
    const totals = new Set<number>();
    for (let seed = 1; seed <= 3; seed++) {
      const result = generateLayout({
        inventory: { ...big, switch: 10 },
        fraction: 1,
        seed,
        generalOnly: true,
        avoid,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.layout.solverKind).toBe('graph');
      totals.add(result.layout.total);
      avoid.add(result.layout.fingerprint);
    }
    expect(totals.size).toBeGreaterThan(1);
  }, 40000);
});
