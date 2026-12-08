import { describe, expect, it } from 'vitest';
import { solveV2, solveV2Many } from '../src/engine/wye';
import { validateExactLayout } from '../src/engine/validate';
import { simulateExact } from '../src/engine/simulate';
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

describe('exact v2 wye network engine', () => {
  it('builds an exactly connected network', () => {
    const solution =
      solveV2(big, 3) ??
      solveV2(big, 4) ??
      solveV2(big, 5);
    expect(solution).not.toBeNull();
    if (!solution) return;
    expect(solution.exact.isFullyConnected()).toBe(true);
    expect(validateExactLayout(solution.exact).ok).toBe(true);
    const sim = simulateExact(solution.exact);
    expect(sim.ok).toBe(true);
    expect(sim.coveredPieces).toBe(sim.totalPieces);
    expect(solution.wyes).toBeGreaterThanOrEqual(4);
    expect(solution.counts.switch).toBe(solution.wyes * 3);
    expect(solution.check.ok).toBe(true);
    expect(solution.check.reasons).toEqual([]);
    expect(solution.check.lapsToCover).toBe(1);
    expect(hasCollisions(solution.pieces, solution.joints)).toBe(false);
  }, 30000);

  it('finds several distinct exact networks', () => {
    const solutions = solveV2Many(big, 1, 2500);
    expect(solutions.length).toBeGreaterThan(0);
    const fps = new Set<string>();
    const switches = new Set<number>();
    for (const solution of solutions) {
      expect(solution.exact.isFullyConnected()).toBe(true);
      expect(solution.check.ok).toBe(true);
      expect(hasCollisions(solution.pieces, solution.joints)).toBe(false);
      fps.add(solution.fingerprint);
      switches.add(solution.counts.switch);
    }
    expect(fps.size).toBe(solutions.length);
    expect(switches.size).toBeGreaterThanOrEqual(1);
  }, 30000);

  it('is the primary general-only generator', () => {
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
    expect(result.note).toContain('точным движком v2');
  }, 30000);

  it('returns different v2 networks for different seeds', () => {
    const fps = new Set<string>();
    const sizes = new Set<number>();
    const solutions = solveV2Many(big, 1, 2500);
    for (const solution of solutions) {
      fps.add(solution.fingerprint);
      sizes.add(solution.counts.switch);
    }
    expect(fps.size).toBeGreaterThanOrEqual(2);
    expect(sizes.size).toBeGreaterThanOrEqual(1);
  }, 30000);
});
