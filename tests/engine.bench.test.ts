import { describe, expect, it } from 'vitest';
import { solveV2Many } from '../src/engine/wye';

describe('v2 scale', () => {
  it('builds networks for 12, 24 and 48 switches', () => {
    for (const [switches, curves] of [
      [12, 30],
      [24, 40],
      [48, 50],
    ] as const) {
      const inv = {
        straight: 50,
        curve: curves,
        switch: switches,
        level: 50,
        crossing: 0,
        bridge: 2,
      };
      const t0 = performance.now();
      const solutions = solveV2Many(inv, 1, 3000);
      const ms = performance.now() - t0;
      console.log(
        `switches=${switches} curves=${curves} solutions=${solutions.length} ms=${ms.toFixed(0)}`,
        solutions.map((s) => `${s.wyes}w/${s.counts.switch}sw/${s.total}p`),
      );
      expect(solutions.length).toBeGreaterThan(0);
      for (const s of solutions) {
        expect(s.check.ok).toBe(true);
        expect(s.counts.switch).toBeLessThanOrEqual(switches);
      }
    }
  }, 30000);
});
