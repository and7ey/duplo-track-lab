import { describe, expect, it } from 'vitest';
import { solveWyeGraph } from '../src/domain/wyeTree';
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

  it('varies the structure between consecutive generations', () => {
    const counts = new Set<number>();
    const fingerprints = new Set<string>();
    const avoid = new Set<string>();
    let hasRing = false;
    let hasTree = false;
    for (let i = 0; i < 10; i++) {
      const result = generateLayout({
        inventory: big,
        fraction: 1,
        generalOnly: true,
        nameKeyCounts: { switchWeb: i },
        avoid,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.layout.solverKind).toBe('wye');
      counts.add(result.layout.counts.switch);
      fingerprints.add(result.layout.fingerprint);
      if (
        result.layout.counts.bridge === 0 &&
        result.layout.counts.switch >= 18
      ) {
        hasRing = true;
      }
      if (result.layout.counts.bridge >= 1) hasTree = true;
      avoid.add(result.layout.fingerprint);
    }
    expect(counts.size).toBeGreaterThanOrEqual(3);
    expect(fingerprints.size).toBeGreaterThanOrEqual(6);
    expect(hasRing).toBe(true);
    expect(hasTree).toBe(true);
  }, 60000);

  it('is selected by general-only generation', () => {
    const result = generateLayout({
      inventory: big,
      fraction: 1,
      seed: 1,
      generalOnly: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.solverKind).toBe('wye');
    expect(result.layout.source).toBe('solver');
    expect(result.layout.nameKey).toBe('switchWeb');
    expect(result.layout.counts.switch).toBeGreaterThanOrEqual(12);
    expect(result.layout.counts.switch % 3).toBe(0);
    expect(result.layout.counts.level).toBeGreaterThanOrEqual(1);
    expect(result.layout.counts.bridge).toBeGreaterThanOrEqual(1);
    expect(result.layout.total).toBeGreaterThan(40);
    expect(result.check.ok).toBe(true);
  }, 30000);
});
