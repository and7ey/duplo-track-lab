import { describe, expect, it } from 'vitest';
import { solveV2 } from '../src/engine/wye';
import { simulateExact } from '../src/engine/simulate';
import type { Inventory } from '../src/domain/types';

const inv: Inventory = {
  straight: 50,
  curve: 50,
  switch: 50,
  level: 50,
  crossing: 0,
  bridge: 2,
};

describe('1000 unique v2 solutions', () => {
  it('passes the simulator for 1000 distinct networks', async () => {
    const seen = new Set<string>();
    let seeds = 0;
    let simFails = 0;
    const t0 = performance.now();
    const marks: Record<number, number> = {};
    while (seen.size < 1000 && seeds < 3000 && performance.now() - t0 < 240000) {
      seeds++;
      const solution = solveV2(inv, seeds);
      if (!solution || seen.has(solution.fingerprint)) continue;
      seen.add(solution.fingerprint);
      if (!simulateExact(solution.exact).ok) simFails++;
      if ([10, 100, 1000].includes(seen.size) && !marks[seen.size]) {
        marks[seen.size] = performance.now() - t0;
      }
      if (seen.size % 25 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    console.log('v2 1000:', {
      seeds,
      unique: seen.size,
      simFails,
      marks,
    });
    expect(seen.size).toBeGreaterThanOrEqual(1000);
    expect(simFails).toBe(0);
  }, 300000);
});
