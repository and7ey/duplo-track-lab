import { describe, expect, it } from 'vitest';
import { solveGeneralGraph } from '../src/domain/graphSolver';
import { generateLayout } from '../src/domain/generate';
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

  it('mixes K4 with trees and rings in general-only mode', () => {
    const avoid = new Set<string>();
    let k4 = false;
    let bridgedK4 = false;
    let ring = false;
    let tree = false;
    for (let i = 0; i < 14; i++) {
      const result = generateLayout({
        inventory: big,
        fraction: 1,
        generalOnly: true,
        nameKeyCounts: { switchWeb: i },
        avoid,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const c = result.layout.counts;
      if (c.switch === 12 && c.curve >= 18 && c.curve <= 48) k4 = true;
      if (c.switch === 12 && c.bridge >= 1) bridgedK4 = true;
      if (c.bridge === 0 && c.switch >= 18) ring = true;
      if (c.bridge >= 1 && c.switch >= 18) tree = true;
      avoid.add(result.layout.fingerprint);
    }
    expect(k4).toBe(true);
    expect(bridgedK4).toBe(true);
    expect(ring).toBe(true);
    expect(tree).toBe(true);
  }, 90000);
});
