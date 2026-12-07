import { describe, expect, it } from 'vitest';
import { solveMatching } from '../src/domain/matchingSolver';
import { checkLayout } from '../src/domain/verify';
import { generateLayout } from '../src/domain/generate';
import type { Inventory } from '../src/domain/types';

const inv: Inventory = {
  straight: 12,
  curve: 30,
  switch: 2,
  level: 0,
  crossing: 1,
  bridge: 0,
};

describe('general open-port matching solver', () => {
  it('builds a non-hardcoded switches+crossing network', () => {
    const sol = solveMatching(inv, 1, 20000);
    expect(sol).not.toBeNull();
    if (!sol) return;
    expect(sol.counts.switch).toBe(2);
    expect(sol.counts.crossing).toBe(1);
    expect(sol.counts.curve).toBeGreaterThanOrEqual(28);
    const check = checkLayout(sol.pieces, sol.joints, {
      piece: 0,
      entry: 'a',
    });
    expect(check.ok).toBe(true);
  }, 30000);

  it('is integrated into the generator with matching flag', () => {
    const result = generateLayout({
      inventory: inv,
      fraction: 1,
      seed: 1,
      attempts: 200,
      useSolver: false,
      usePortSolver: true,
      matchingTimeBudgetMs: 20000,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.source).toBe('solver');
    expect(result.layout.solverKind).toBe('port');
    expect(result.layout.matching).toBe(true);
    expect(result.layout.counts.switch).toBe(2);
    expect(result.layout.counts.crossing).toBe(1);
    expect(result.check.ok).toBe(true);
  }, 30000);
});
