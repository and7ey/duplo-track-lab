import { describe, expect, it } from 'vitest';
import { Alg } from '../src/engine/exact';
import {
  approachKey,
  buildReachTable,
  buildResourceReachTable,
  exactApproachKey,
  pathCosts,
  relativeKey,
} from '../src/engine/reachability';
import { pose, samePose, stepExact } from '../src/engine/pose';
import { solveNetworkDfs, type NetworkDfsStats } from '../src/engine/networkDfs';
import { ExactLayout } from '../src/engine/layout';
import { pieceById, portById, STANDARD_CATALOG } from '../src/engine/catalog';

describe('bounded reachability ordering', () => {
  it('contains exact relative poses of short S/L/R paths', () => {
    const table = buildReachTable(4);
    const a = pose(Alg.zero, Alg.zero, Alg.zero, 0);
    const b = pose(Alg.rat(128), Alg.zero, Alg.zero, 0);
    expect(table.has(relativeKey(a, b))).toBe(true);
    const mat = approachKey(a, pose(Alg.zero, Alg.zero, Alg.zero, 12));
    expect(table.has(mat)).toBe(true);
  });

  it('does not change network DFS correctness', () => {
    const solutions = solveNetworkDfs(
      { straight: 30, curve: 40, switch: 12, level: 10, crossing: 0, bridge: 0 },
      { maxPieces: 70, maxNodes: 50000, maxResults: 2, timeMs: 3000, seed: 1 },
    );
    expect(solutions.length).toBeGreaterThan(0);
    for (const s of solutions) expect(s.check.ok).toBe(true);
  });
});

describe('resource reachability with inventory', () => {
  it('counts straight and curve pieces separately', () => {
    const table = buildResourceReachTable(4);
    const a = pose(Alg.zero, Alg.zero, Alg.zero, 0);
    const end = stepExact(a, 'S');
    const target = { ...end, h: (end.h - 12 + 24) % 24 };
    expect(exactApproachKey(a, target)).toBe(
      `${Alg.rat(128).toString()}|0|0`,
    );
    expect(pathCosts(table, a, target, { curve: 0, straight: 1 })).toContainEqual(
      { curve: 0, straight: 1 },
    );
    expect(pathCosts(table, a, target, { curve: 0, straight: 0 })).toEqual([]);

    const turn = stepExact(a, 'L');
    const turnTarget = { ...turn, h: (turn.h - 12 + 24) % 24 };
    expect(
      pathCosts(table, a, turnTarget, { curve: 1, straight: 0 }),
    ).toContainEqual({ curve: 1, straight: 0 });
    expect(pathCosts(table, a, turnTarget, { curve: 0, straight: 1 })).toEqual(
      [],
    );

    const right = stepExact(a, 'R');
    const rightTarget = { ...right, h: (right.h - 12 + 24) % 24 };
    expect(
      pathCosts(table, a, rightTarget, { curve: 1, straight: 0 }),
    ).toContainEqual({ curve: 1, straight: 0 });
  });

  it('matches stepExact with real piece placement for S/L/R', () => {
    const STRAIGHT = pieceById(STANDARD_CATALOG, 'straight')!;
    const CURVE = pieceById(STANDARD_CATALOG, 'curve')!;
    const sequences = ['S', 'L', 'R', 'LL', 'LR', 'RL', 'RR', 'LRLR', 'SSLL'];
    for (const seq of sequences) {
      const layout = new ExactLayout();
      const base = layout.place(STRAIGHT, Alg.zero, Alg.zero, Alg.zero, 0);
      let cur = { piece: base.id, port: 'b' };
      const start = layout.port(cur.piece, cur.port);
      const expected = [...seq].reduce(
        (p, ch) => stepExact(p, ch as 'S' | 'L' | 'R'),
        start,
      );
      for (const ch of seq) {
        const kind = portById(layout.pieces[cur.piece].type, cur.port)!.kind;
        if (ch === 'S') {
          const placed = layout.attach(
            STRAIGHT,
            'a',
            layout.port(cur.piece, cur.port),
            kind,
            cur,
          );
          cur = { piece: placed.id, port: 'b' };
        } else if (ch === 'L') {
          const placed = layout.attach(
            CURVE,
            'a',
            layout.port(cur.piece, cur.port),
            kind,
            cur,
          );
          cur = { piece: placed.id, port: 'b' };
        } else {
          const placed = layout.attach(
            CURVE,
            'b',
            layout.port(cur.piece, cur.port),
            kind,
            cur,
          );
          cur = { piece: placed.id, port: 'a' };
        }
      }
      expect(samePose(layout.port(cur.piece, cur.port), expected)).toBe(true);
    }
  });

  it('finds no path when the budget is too small', () => {
    const table = buildResourceReachTable(6);
    const a = pose(Alg.zero, Alg.zero, Alg.zero, 0);
    let end = a;
    for (const ch of ['L', 'L', 'L', 'L', 'L', 'L'] as const) {
      end = stepExact(end, ch);
    }
    const target = { ...end, h: (end.h - 12 + 24) % 24 };
    expect(pathCosts(table, a, target, { curve: 3, straight: 0 })).toEqual([]);
    expect(pathCosts(table, a, target, { curve: 6, straight: 0 })).toContainEqual(
      { curve: 6, straight: 0 },
    );
  });
});

describe('exact reverse pruning', () => {
  const inventory = {
    straight: 50,
    curve: 50,
    switch: 18,
    level: 20,
    crossing: 2,
    bridge: 0,
  };
  for (const seed of [2, 3]) {
    it(`prunes dead ends for seed ${seed}`, () => {
      const options = {
        seed,
        maxResults: 2,
        maxNodes: 20000,
        maxPieces: 24,
        timeMs: 600,
        fillGaps: true,
      };
      const off = solveNetworkDfs(inventory, {
        ...options,
        reversePrune: false,
      });
      const stats: NetworkDfsStats = {
        reverseChecks: 0,
        reversePruned: 0,
        growthChecks: 0,
        growthPruned: 0,
        exhausted: false,
      };
      const on = solveNetworkDfs(inventory, { ...options, stats });
      expect(stats.reverseChecks).toBeGreaterThan(0);
      expect(stats.reversePruned).toBeGreaterThan(0);
      // Время ограничено, поэтому сравниваем не наборы, а валидность:
      // равенство наборов проверяется на исчерпывающем поиске ниже.
      for (const solution of off) expect(solution.check.ok).toBe(true);
      for (const solution of on) expect(solution.check.ok).toBe(true);
    }, 30000);
  }
});

describe('reverse pruning in the growth phase', () => {
  it('exhausts the search and keeps every solution', () => {
    const inventory = {
      straight: 20,
      curve: 40,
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
    });
    const stats: NetworkDfsStats = {
      reverseChecks: 0,
      reversePruned: 0,
      growthChecks: 0,
      growthPruned: 0,
      exhausted: false,
    };
    const on = solveNetworkDfs(inventory, { ...options, stats });
    expect(stats.exhausted).toBe(true);
    expect(stats.growthPruned).toBeGreaterThan(0);
    expect(on.map((s) => s.fingerprint).sort()).toEqual(
      off.map((s) => s.fingerprint).sort(),
    );
    expect(off.length).toBeGreaterThan(0);
    for (const solution of on) expect(solution.check.ok).toBe(true);
  }, 60000);
});
