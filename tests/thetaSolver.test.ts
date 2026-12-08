import { describe, expect, it } from 'vitest';
import { solveTheta } from '../src/domain/thetaSolver';
import { generateLayout } from '../src/domain/generate';
import { routeForSwitchStates } from '../src/domain/verify';
import type { Inventory } from '../src/domain/types';

const inv: Inventory = {
  straight: 6,
  curve: 30,
  switch: 2,
  level: 0,
  crossing: 0,
  bridge: 0,
};

describe('theta solver', () => {
  it('builds two loops on a shared straight segment', () => {
    const solutions = solveTheta(inv, 5000);
    expect(solutions.length).toBeGreaterThan(0);
    const solution = solutions[0];
    expect(solution.span).toBeGreaterThanOrEqual(1);
    expect(solution.counts.switch).toBe(2);
    expect(solution.counts.straight).toBeGreaterThanOrEqual(
      solution.span,
    );
    expect(solution.check.ok).toBe(true);
    expect(solution.counts.curve).toBeLessThanOrEqual(inv.curve);
    expect(solution.counts.straight).toBeLessThanOrEqual(inv.straight);
  });

  it('lets the shared segment be travelled in both directions', () => {
    const solution = solveTheta(inv, 5000)[0];
    expect(solution).toBeTruthy();
    const fromStem = routeForSwitchStates(
      solution.pieces,
      solution.joints,
      { piece: 0, entry: 'stem' },
    );
    const fromBranch = routeForSwitchStates(
      solution.pieces,
      solution.joints,
      { piece: 0, entry: 'l' },
    );
    const sharedDirections = (route: typeof fromStem) =>
      new Set(
        route.route
          .filter((tr) => tr.piece >= 1 && tr.piece <= solution.span)
          .map((tr) => `${tr.from}>${tr.to}`),
      );
    expect(sharedDirections(fromStem)).toContain('b>a');
    expect(sharedDirections(fromBranch)).toContain('a>b');
  });

  it('is selected by the generator for a two-switch set', () => {
    const result = generateLayout({
      inventory: inv,
      fraction: 1,
      seed: 1,
      attempts: 300,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.nameKey).toBe('theta');
    expect(result.layout.solverKind).toBe('theta');
    expect(result.layout.startEntry).toBe('stem');
    expect(result.layout.counts.switch).toBe(2);
    expect(result.check.ok).toBe(true);
  }, 20000);

  it('varies the shared span instead of repeating one theta', () => {
    const avoid = new Set<string>();
    const totals = new Set<number>();
    for (let seed = 1; seed <= 4; seed++) {
      const result = generateLayout({
        inventory: { ...inv, straight: 12, curve: 40 },
        fraction: 1,
        seed,
        attempts: 300,
        avoid,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      totals.add(result.layout.total);
      avoid.add(result.layout.fingerprint);
    }
    expect(totals.size).toBeGreaterThan(1);
  }, 40000);
});

describe('theta with level crossings and a bridge', () => {
  it('uses level crossings on the loops', () => {
    const solutions = solveTheta(
      { ...inv, level: 1, straight: 6 },
      5000,
    );
    expect(solutions.length).toBeGreaterThan(0);
    const solution = solutions[0];
    expect(solution.counts.level).toBeGreaterThanOrEqual(1);
    expect(solution.check.ok).toBe(true);
  });

  it('puts a bridge on the shared run when one bridge kit is available', () => {
    const solutions = solveTheta(
      {
        ...inv,
        straight: 16,
        curve: 30,
        bridge: 1,
      },
      5000,
    );
    expect(solutions.length).toBe(1);
    const solution = solutions[0];
    expect(solution.counts.bridge).toBe(1);
    expect(solution.counts.switch).toBe(2);
    expect(solution.span).toBe(8);
    expect(solution.check.ok).toBe(true);
    expect(solution.counts.straight).toBeLessThanOrEqual(16);
  });

  it('is selected by the generator with a bridge and a level crossing', () => {
    const result = generateLayout({
      inventory: {
        straight: 20,
        curve: 30,
        switch: 2,
        level: 1,
        crossing: 0,
        bridge: 1,
      },
      fraction: 1,
      seed: 1,
      attempts: 300,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.nameKey).toBe('theta');
    expect(result.layout.solverKind).toBe('theta');
    expect(result.layout.counts.bridge).toBe(1);
    expect(result.layout.counts.level).toBeGreaterThanOrEqual(1);
    expect(result.check.ok).toBe(true);
  }, 20000);
});
