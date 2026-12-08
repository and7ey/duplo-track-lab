import { describe, expect, it } from 'vitest';
import { Alg } from '../src/engine/exact';
import { approachKey, buildReachTable, relativeKey } from '../src/engine/reachability';
import { pose } from '../src/engine/pose';
import { solveNetworkDfs } from '../src/engine/networkDfs';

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
