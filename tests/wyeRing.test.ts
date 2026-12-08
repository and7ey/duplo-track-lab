import { describe, expect, it } from 'vitest';
import { solveRingGraph } from '../src/domain/wyeRing';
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

describe('ring networks from three-way junctions', () => {
  it('builds triangular and hexagonal ring meshes', () => {
    const solutions = [
      ...solveRingGraph(big, 1, 4000),
      ...solveRingGraph(big, 2, 4000),
      ...solveRingGraph(big, 3, 4000),
    ];
    expect(solutions.length).toBeGreaterThan(0);
    const modes = new Set(solutions.map((s) => s.mode));
    expect([...modes].some((m) => m.startsWith('ring3'))).toBe(true);
    expect([...modes].some((m) => m.startsWith('ring6'))).toBe(true);

    for (const solution of solutions) {
      expect(solution.counts.switch).toBeGreaterThanOrEqual(18);
      expect(solution.check.ok).toBe(true);
      expect(solution.check.reasons).toEqual([]);
      expect(solution.check.lapsToCover).toBe(1);
      expect(hasCollisions(solution.pieces, solution.joints)).toBe(false);
    }
  }, 30000);

  it('contains a fully closed hexagonal mesh without leaf loops', () => {
    const solutions = [
      ...solveRingGraph(big, 1, 4000),
      ...solveRingGraph(big, 2, 4000),
    ];
    const mesh = solutions.find(
      (s) =>
        s.mode === 'ring6-3' &&
        s.counts.switch === 18 &&
        s.counts.curve === 24,
    );
    expect(mesh).toBeDefined();
    if (!mesh) return;
    expect(mesh.counts.straight + mesh.counts.level).toBe(0);
    expect(mesh.check.ok).toBe(true);
    expect(hasCollisions(mesh.pieces, mesh.joints)).toBe(false);
  }, 30000);

  it('is mixed with tree networks in general-only mode', () => {
    const avoid = new Set<string>();
    let ring = false;
    let tree = false;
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
      if (
        result.layout.counts.bridge === 0 &&
        result.layout.counts.switch >= 18
      ) {
        ring = true;
      }
      if (result.layout.counts.bridge >= 1) tree = true;
      avoid.add(result.layout.fingerprint);
    }
    expect(ring).toBe(true);
    expect(tree).toBe(true);
  }, 60000);
});
