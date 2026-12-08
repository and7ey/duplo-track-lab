import { describe, expect, it } from 'vitest';
import { solveGeneralGraph } from '../src/domain/graphSolver';
import { hasCollisions } from '../src/domain/verify';
import type { Inventory } from '../src/domain/types';

const big: Inventory = {
  straight: 50,
  curve: 50,
  switch: 50,
  level: 50,
  crossing: 0,
  bridge: 2,
};

describe('general K4 graph solver', () => {
  it('builds a closed K4 from four three-way junctions', () => {
    const solutions = [
      ...solveGeneralGraph(big, 1, 4000),
      ...solveGeneralGraph(big, 2, 4000),
      ...solveGeneralGraph(big, 3, 4000),
    ];
    expect(solutions.length).toBeGreaterThan(0);
    for (const solution of solutions) {
      expect(solution.mode.startsWith('k4')).toBe(true);
      expect(solution.counts.switch).toBe(12);
      expect(solution.counts.curve).toBeGreaterThanOrEqual(18);
      expect(solution.counts.level).toBeGreaterThanOrEqual(1);
      expect(solution.check.ok).toBe(true);
      expect(solution.check.reasons).toEqual([]);
      expect(solution.check.lapsToCover).toBe(1);
      expect(hasCollisions(solution.pieces, solution.joints)).toBe(false);
    }
  }, 30000);

  it('supports a bridge in a K4 edge', () => {
    const solutions = [
      ...solveGeneralGraph(big, 1, 4000),
      ...solveGeneralGraph(big, 2, 4000),
    ];
    const bridged = solutions.find(
      (s) => s.mode.startsWith('k4-') && s.counts.bridge >= 1,
    );
    expect(bridged).toBeDefined();
    if (!bridged) return;
    expect(bridged.check.ok).toBe(true);
    expect(hasCollisions(bridged.pieces, bridged.joints)).toBe(false);
  }, 30000);

  // K4 теперь fallback; general-only проверяется в randomGraph.test.ts.
});
