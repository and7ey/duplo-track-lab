import { describe, expect, it } from 'vitest';
import { synthesizeReverse } from '../src/engine/reverseBuild';
import { simulateExact } from '../src/engine/simulate';
import { validateExactLayout } from '../src/engine/validate';

describe('reverse synthesis with a plan', () => {
  const inventory = {
    switch: 15,
    curve: 50,
    straight: 30,
    crossing: 0,
  };

  it('builds a validated closed network from a root wye', () => {
    const solution = synthesizeReverse(inventory, {
      root: 'wye',
      minSwitches: 12,
      maxNodes: 50000,
      timeMs: 5000,
      horizon: 10,
      seed: 1,
    });
    expect(solution).not.toBeNull();
    if (!solution) return;
    expect(solution.plan.length).toBeGreaterThan(0);
    expect(solution.counts.switch).toBeGreaterThanOrEqual(12);
    expect(solution.counts.curve).toBeLessThanOrEqual(inventory.curve);
    expect(solution.counts.straight).toBeLessThanOrEqual(inventory.straight);
    expect(validateExactLayout(solution.layout).ok).toBe(true);
    expect(validateExactLayout(solution.layout).openPorts).toEqual([]);
    expect(solution.check.ok).toBe(true);
    const sim = simulateExact(solution.layout);
    expect(sim.ok).toBe(true);
    expect(sim.coveredPieces).toBe(sim.totalPieces);
  }, 30000);

  it('produces many distinct exact layouts from different seeds', () => {
    const seen = new Set<string>();
    let valid = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const solution = synthesizeReverse(inventory, {
        root: 'wye',
        minSwitches: 12,
        maxNodes: 50000,
        timeMs: 5000,
        horizon: 10,
        seed,
      });
      if (!solution) continue;
      expect(validateExactLayout(solution.layout).ok).toBe(true);
      expect(solution.check.ok).toBe(true);
      expect(simulateExact(solution.layout).ok).toBe(true);
      seen.add(solution.fingerprint);
      valid++;
    }
    expect(valid).toBeGreaterThanOrEqual(15);
    expect(seen.size).toBeGreaterThanOrEqual(10);
  }, 60000);
});
