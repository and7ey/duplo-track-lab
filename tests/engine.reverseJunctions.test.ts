import { describe, expect, it } from 'vitest';
import { Alg } from '../src/engine/exact';
import { pose, type ExactPose } from '../src/engine/pose';
import {
  growChildren,
  reverseClosureFeasible,
  type ReverseInventory,
} from '../src/engine/reverseJunctions';
import { solveNetworkDfs, type NetworkDfsStats } from '../src/engine/networkDfs';
import { ExactLayout } from '../src/engine/layout';
import { pieceById, STANDARD_CATALOG } from '../src/engine/catalog';
import { placeWye } from '../src/engine/wye';

const inv = (o: Partial<ReverseInventory>): ReverseInventory => ({
  switch: 0,
  curve: 0,
  straight: 0,
  crossing: 0,
  ...o,
});

const samePose = (a: ExactPose, b: ExactPose): boolean =>
  a.x.equals(b.x) &&
  a.y.equals(b.y) &&
  a.z.equals(b.z) &&
  a.h === b.h;

describe('reverse junction solver', () => {
  it('matches the real wye placement for child stems', () => {
    const STRAIGHT = pieceById(STANDARD_CATALOG, 'straight')!;
    for (const k of [0, 2, 5]) {
      const layout = new ExactLayout();
      const base = layout.place(STRAIGHT, Alg.zero, Alg.zero, Alg.zero, 0);
      const origin = layout.port(base.id, 'b');
      let cur = { piece: base.id, port: 'b' };
      for (let i = 0; i < k; i++) {
        const next = layout.attach(
          STRAIGHT,
          'a',
          layout.port(cur.piece, cur.port),
          'track',
          cur,
        );
        cur = { piece: next.id, port: 'b' };
      }
      const wye = placeWye(layout, cur)!;
      const children = growChildren(origin, k);
      expect(
        samePose(
          children.b.pose,
          layout.port(wye.stems.b.piece, wye.stems.b.port),
        ),
      ).toBe(true);
      expect(
        samePose(
          children.c.pose,
          layout.port(wye.stems.c.piece, wye.stems.c.port),
        ),
      ).toBe(true);
    }
  });

  it('decides simple closure obligations', () => {
    const a = pose(Alg.zero, Alg.zero, Alg.zero, 12);
    const mating = pose(Alg.zero, Alg.zero, Alg.zero, 0);
    const straightEnd = pose(Alg.rat(-128), Alg.zero, Alg.zero, 0);

    expect(reverseClosureFeasible([], inv({})).status).toBe('closed');
    expect(
      reverseClosureFeasible(
        [{ id: 0, pose: a }, { id: 1, pose: mating }],
        inv({}),
      ).status,
    ).toBe('closed');
    expect(
      reverseClosureFeasible(
        [{ id: 0, pose: a }, { id: 1, pose: straightEnd }],
        inv({ straight: 1 }),
      ).status,
    ).toBe('closed');
    expect(
      reverseClosureFeasible(
        [{ id: 0, pose: a }, { id: 1, pose: straightEnd }],
        inv({ straight: 0 }),
      ).status,
    ).toBe('impossible');
    expect(
      reverseClosureFeasible(
        [{ id: 0, pose: a }],
        inv({ switch: 3, straight: 2, curve: 10 }),
      ).status,
    ).toBe('closed');
    expect(
      reverseClosureFeasible(
        [{ id: 0, pose: a }],
        inv({ switch: 3, straight: 2, curve: 9 }),
      ).status,
    ).toBe('impossible');
  });

  it('keeps every solution in an exhaustive network search', () => {
    const inventory = {
      straight: 20,
      curve: 30,
      switch: 9,
      level: 0,
      crossing: 0,
      bridge: 0,
    };
    const options = {
      seed: 1,
      maxResults: 100,
      maxNodes: 300000,
      maxPieces: 20,
      timeMs: 20000,
      fillGaps: true,
    };
    const off = solveNetworkDfs(inventory, {
      ...options,
      reversePrune: false,
      reverseJunctions: false,
    });
    const stats: NetworkDfsStats = {
      reverseChecks: 0,
      reversePruned: 0,
      growthChecks: 0,
      growthPruned: 0,
      exhausted: false,
      reverseExactChecks: 0,
      reverseExactPruned: 0,
      reverseExactUnknown: 0,
    };
    const on = solveNetworkDfs(inventory, {
      ...options,
      reverseJunctions: true,
      reverseNodes: 2000,
      reverseTimeMs: 15,
      stats,
    });
    expect(stats.exhausted).toBe(true);
    expect(stats.reverseExactChecks).toBeGreaterThan(0);
    expect(stats.reverseExactPruned).toBeGreaterThan(0);
    expect(on.map((s) => s.fingerprint).sort()).toEqual(
      off.map((s) => s.fingerprint).sort(),
    );
    expect(off.length).toBeGreaterThan(0);
    for (const solution of on) expect(solution.check.ok).toBe(true);
  }, 60000);
});
