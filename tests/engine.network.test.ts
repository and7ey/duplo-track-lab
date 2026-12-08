import { describe, expect, it } from 'vitest';
import { solveNetworkDfs } from '../src/engine/networkDfs';
import { validateExactLayout } from '../src/engine/validate';
import { simulateExact } from '../src/engine/simulate';
import { generateLayout } from '../src/domain/generate';
import type { Inventory } from '../src/domain/types';

const base: Inventory = {
  straight: 30,
  curve: 40,
  switch: 12,
  level: 10,
  crossing: 0,
  bridge: 0,
};

describe('exact network DFS', () => {
  it('closes all ports and passes validation/simulation', () => {
    const solutions = solveNetworkDfs(base, {
      maxPieces: 70,
      maxNodes: 50000,
      maxResults: 3,
      timeMs: 4000,
      seed: 1,
    });
    expect(solutions.length).toBeGreaterThan(0);
    for (const solution of solutions) {
      expect(solution.counts.switch).toBeGreaterThanOrEqual(6);
      expect(solution.counts.switch).toBeLessThanOrEqual(base.switch);
      expect(solution.counts.curve).toBeLessThanOrEqual(base.curve);
      expect(validateExactLayout(solution.exact).ok).toBe(true);
      expect(solution.check.ok).toBe(true);
      const sim = simulateExact(solution.exact);
      expect(sim.ok).toBe(true);
      expect(sim.coveredPieces).toBe(sim.totalPieces);
    }
  }, 30000);

  it('uses inventory counters and backtracking', () => {
    const small = { ...base, switch: 6, curve: 20, straight: 8, level: 4 };
    const solutions = solveNetworkDfs(small, {
      maxPieces: 70,
      maxNodes: 50000,
      maxResults: 3,
      timeMs: 3000,
      seed: 2,
    });
    expect(solutions.length).toBeGreaterThan(0);
    for (const solution of solutions) {
      expect(solution.counts.switch).toBeLessThanOrEqual(6);
      expect(solution.counts.curve).toBeLessThanOrEqual(20);
    }
  }, 30000);

  it('feeds the UI generator with exact networks', () => {
    const big: Inventory = {
      straight: 50,
      curve: 50,
      switch: 50,
      level: 50,
      crossing: 0,
      bridge: 2,
    };
    const result = generateLayout({
      inventory: big,
      fraction: 1,
      seed: 1,
      generalOnly: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.solverKind).toBe('v2');
    expect(result.layout.counts.switch).toBeGreaterThanOrEqual(12);
    expect(result.check.ok).toBe(true);
  }, 30000);
});
