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
