import { describe, expect, it } from 'vitest';
import { solveV2Bridge } from '../src/engine/wye';

describe('v2 3D bridge network', () => {
  it('builds a closed tree with an exact ramp/span bridge', () => {
    const inv = {
      straight: 20,
      curve: 30,
      switch: 6,
      level: 0,
      crossing: 0,
      bridge: 1,
    };
    const result = solveV2Bridge(inv);
    expect(result).not.toBeNull();
    if (!result) return;
    expect(result.bridgeUses).toBe(1);
    expect(result.validation.ok).toBe(true);
    expect(result.validation.openPorts).toEqual([]);
    expect(result.crestZ).toBeCloseTo(76.8, 6);
    const kinds = new Set(result.exact.pieces.map((p) => p.type.id));
    expect(kinds.has('ramp')).toBe(true);
    expect(kinds.has('span')).toBe(true);
  });
});

import { solveV2BridgeLayout } from '../src/engine/wye';
import { simulateExact } from '../src/engine/simulate';

describe('v2 bridge in the UI model', () => {
  it('collapses ramp/span/span/ramp into one exact bridge macro', () => {
    const inv = {
      straight: 50,
      curve: 50,
      switch: 50,
      level: 50,
      crossing: 4,
      bridge: 2,
    };
    const result = solveV2BridgeLayout(inv);
    expect(result).not.toBeNull();
    if (!result) return;
    expect(result.crestZ).toBeCloseTo(76.8, 6);
    expect(result.counts.bridge).toBe(1);
    expect(result.counts.switch).toBe(6);
    expect(result.counts.curve).toBe(20);
    expect(result.check.ok).toBe(true);
    expect(result.check.route.length).toBeGreaterThan(0);
    expect(result.pieces.some((p) => p.kind === 'bridge')).toBe(true);
    const sim = simulateExact(result.exact);
    expect(sim.ok).toBe(true);
    expect(sim.coveredPieces).toBe(result.pieces.length);
  });
});
