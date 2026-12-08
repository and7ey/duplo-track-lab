import { describe, expect, it } from 'vitest';
import { generateLayout } from '../src/domain/generate';

describe('crossing inventory diversity', () => {
  it('does not collapse to figure-eights when switches allow wye networks', () => {
    const inventory = {
      straight: 10,
      curve: 24,
      switch: 6,
      level: 0,
      crossing: 2,
      bridge: 0,
    };
    const crossings: number[] = [];
    for (let seed = 1; seed <= 4; seed++) {
      const result = generateLayout({
        inventory,
        fraction: 1,
        seed,
        generalOnly: true,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      crossings.push(result.layout.counts.crossing);
    }
    expect(crossings.some((n) => n === 0)).toBe(true);
    expect(crossings.some((n) => n > 0)).toBe(true);
  }, 30000);

  it('still builds the figure-eight when there are too few switches for a wye tree', () => {
    const inventory = {
      straight: 2,
      curve: 24,
      switch: 4,
      level: 0,
      crossing: 2,
      bridge: 0,
    };
    const result = generateLayout({
      inventory,
      fraction: 1,
      seed: 1,
      generalOnly: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.counts.crossing).toBe(1);
    expect(result.layout.counts.switch).toBe(0);
    expect(result.check.ok).toBe(true);
  }, 30000);
});
