import { describe, expect, it } from 'vitest';
import { solveMatching } from '../src/domain/matchingSolver';
import { checkLayout } from '../src/domain/verify';
import type { Inventory } from '../src/domain/types';

const inv: Inventory = {
  straight: 30,
  curve: 60,
  switch: 4,
  level: 0,
  crossing: 1,
  bridge: 0,
};

describe('scaled open-port matching', () => {
  it('builds a network with four switches and a crossing', () => {
    const sol = solveMatching(inv, 1, 20000);
    expect(sol).not.toBeNull();
    if (!sol) return;
    expect(sol.counts.switch).toBe(4);
    expect(sol.counts.crossing).toBe(1);
    expect(sol.counts.curve).toBeGreaterThanOrEqual(40);
    expect(
      checkLayout(sol.pieces, sol.joints, { piece: 0, entry: 'a' }).ok,
    ).toBe(true);
  }, 30000);

});

describe('matching scale cap', () => {
  it('never attempts more than eight open ports', () => {
    const steps: number[] = [];
    const sol = solveMatching(
      {
        straight: 60,
        curve: 100,
        switch: 8,
        level: 0,
        crossing: 1,
        bridge: 0,
      },
      1,
      10000,
      false,
      (step) => steps.push(step.open.length),
    );
    expect(sol).not.toBeNull();
    expect(Math.max(...steps)).toBeLessThanOrEqual(8);
    expect(sol?.counts.switch).toBe(4);
  }, 20000);
});
