import { describe, expect, it } from 'vitest';
import { solveWyeGraph } from '../src/domain/wyeTree';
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

describe('three-way wye tree engine', () => {
  it('builds a branching closed network from real three-way junctions', () => {
    const solutions = solveWyeGraph(big, 2, 4000);
    expect(solutions.length).toBeGreaterThan(0);
    const best = solutions.reduce((a, b) => (a.wyes >= b.wyes ? a : b));
    expect(best.wyes).toBeGreaterThanOrEqual(4);
    expect(best.balloons).toBe(best.wyes / 2 + 1);
    expect(best.counts.switch).toBe(best.wyes * 3);
    expect(best.counts.switch).toBeGreaterThanOrEqual(8);
    expect(best.counts.curve).toBe(best.balloons * 10);
    expect(best.counts.level).toBeGreaterThanOrEqual(1);
    expect(best.counts.bridge).toBeGreaterThanOrEqual(1);
    expect(best.total).toBeGreaterThan(40);
    expect(best.check.ok).toBe(true);
    expect(best.check.reasons).toEqual([]);
    expect(best.check.lapsToCover).toBe(1);
    expect(hasCollisions(best.pieces, best.joints)).toBe(false);
  });

  it('scales to eight junctions and twenty-four switches', () => {
    const solutions = solveWyeGraph(big, 2, 4000);
    const large = solutions.find((s) => s.wyes >= 8);
    expect(large).toBeDefined();
    if (!large) return;
    expect(large.counts.switch).toBe(24);
    expect(large.balloons).toBe(5);
    expect(large.counts.curve).toBe(50);
    expect(large.check.ok).toBe(true);
    expect(hasCollisions(large.pieces, large.joints)).toBe(false);
  });

  it('produces distinct fingerprints for different seeds', () => {
    const fingerprints = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) {
      for (const solution of solveWyeGraph(big, seed, 2000)) {
        fingerprints.add(solution.fingerprint);
      }
    }
    expect(fingerprints.size).toBeGreaterThanOrEqual(6);
  }, 30000);

  it('varies tree size and crown between seeds', () => {
    const sizes = new Set<number>();
    const fingerprints = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) {
      for (const solution of solveWyeGraph(big, seed, 1500)) {
        sizes.add(solution.wyes);
        fingerprints.add(solution.fingerprint);
      }
    }
    expect(sizes.size).toBeGreaterThanOrEqual(3);
    expect(fingerprints.size).toBeGreaterThanOrEqual(4);
  }, 30000);

  it('builds valid tree solutions directly', () => {
    const solutions = solveWyeGraph(big, 1, 3000);
    expect(solutions.length).toBeGreaterThan(0);
    for (const solution of solutions) {
      expect(solution.counts.switch).toBeGreaterThanOrEqual(12);
      expect(solution.check.ok).toBe(true);
      expect(hasCollisions(solution.pieces, solution.joints)).toBe(false);
    }
  }, 30000);
});
