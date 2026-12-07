import { describe, expect, it } from 'vitest';
import { solvePortGraph } from '../src/domain/portSolver';
import { generateLayout } from '../src/domain/generate';
import type { Inventory } from '../src/domain/types';

function inv(partial: Partial<Inventory>): Inventory {
  return {
    straight: 0,
    curve: 0,
    switch: 0,
    level: 0,
    crossing: 0,
    bridge: 0,
    ...partial,
  };
}

describe('port-graph solver', () => {
  it('closes a dogbone through open switch ports', () => {
    const sol = solvePortGraph({
      inventory: inv({ curve: 20, switch: 2 }),
      seed: 1,
    });
    expect(sol).not.toBeNull();
    if (!sol) return;
    expect(sol.counts.switch).toBe(2);
    expect(sol.counts.curve).toBe(20);
    expect(sol.check.ok).toBe(true);
  });

  it('builds a crossing figure-eight through open crossing ports', () => {
    const sol = solvePortGraph({
      inventory: inv({ curve: 24, straight: 2, crossing: 1 }),
      seed: 2,
    });
    expect(sol).not.toBeNull();
    if (!sol) return;
    expect(sol.counts.crossing).toBe(1);
    expect(sol.counts.curve).toBe(24);
    expect(sol.check.ok).toBe(true);
  });

  it('builds a multi-loop network with switches and a crossing', () => {
    const sol = solvePortGraph({
      inventory: inv({
        curve: 30,
        straight: 12,
        switch: 2,
        crossing: 1,
      }),
      seed: 3,
    });
    expect(sol).not.toBeNull();
    if (!sol) return;
    expect(sol.counts.crossing).toBe(1);
    expect(sol.counts.switch).toBe(2);
    expect(sol.counts.curve).toBeGreaterThanOrEqual(28);
    expect(sol.check.ok).toBe(true);
  });

  it('is used by the generator for switches plus crossing', () => {
    const result = generateLayout({
      inventory: inv({
        curve: 30,
        straight: 12,
        switch: 2,
        crossing: 1,
      }),
      fraction: 1,
      seed: 9,
      attempts: 200,
      useSolver: false,
      usePortSolver: true,
      matchingTimeBudgetMs: 1000,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.source).toBe('solver');
    expect(result.layout.solverKind).toBe('port');
    expect(result.layout.counts.switch).toBe(2);
    expect(result.layout.counts.crossing).toBe(1);
    expect(result.check.ok).toBe(true);
  }, 20000);

  it('is used by the generator for a dogbone set', () => {
    const result = generateLayout({
      inventory: inv({ curve: 20, switch: 2 }),
      fraction: 1,
      seed: 7,
      attempts: 200,
      useSolver: false,
      usePortSolver: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.source).toBe('solver');
    expect(result.layout.solverKind).toBe('port');
    expect(result.layout.nameKey).toBe('doubleLoop');
    expect(result.layout.counts.switch).toBe(2);
    expect(result.check.ok).toBe(true);
  });

  it('is used by the generator for a crossing figure-eight', () => {
    const result = generateLayout({
      inventory: inv({ curve: 24, straight: 2, crossing: 1 }),
      fraction: 1,
      seed: 8,
      attempts: 200,
      useSolver: false,
      usePortSolver: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.source).toBe('solver');
    expect(result.layout.solverKind).toBe('port');
    expect(result.layout.nameKey).toBe('figureEight');
    expect(result.layout.counts.crossing).toBe(1);
    expect(result.check.ok).toBe(true);
  });
});
