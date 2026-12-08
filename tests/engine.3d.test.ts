import { describe, expect, it } from 'vitest';
import { Alg } from '../src/engine/exact';
import { ExactLayout } from '../src/engine/layout';
import { buildBridgeEdge } from '../src/engine/bridgeEdge';
import { STANDARD_CATALOG, pieceById } from '../src/engine/catalog';
import { validateExactLayout } from '../src/engine/validate';

describe('exact 3D bridge edge', () => {
  it('climbs and descends back to z=0 over 1024 mm', () => {
    const layout = new ExactLayout();
    const straight = pieceById(STANDARD_CATALOG, 'straight')!;
    const start = layout.place(straight, Alg.zero, Alg.zero, Alg.zero, 0);
    const bridge = buildBridgeEdge(layout, { piece: start.id, port: 'b' });
    expect(bridge).not.toBeNull();
    if (!bridge) return;
    const end = layout.port(bridge.end.piece, bridge.end.port);
    expect(end.z.isZero()).toBe(true);
    expect(end.x.equals(Alg.rat(1152))).toBe(true);
    expect(end.y.isZero()).toBe(true);
    expect(bridge.rampPieces).toBe(2);
    expect(bridge.spanPieces).toBe(2);
    expect(layout.joints.length).toBe(4);
    // Все стыки точные; открыты только вход straight.a и выход ramp.low.
    const validation = validateExactLayout(layout);
    expect(validation.errors.some((e) => e.includes('не совпал'))).toBe(false);
    expect(validation.openPorts.length).toBe(2);
  });
});
