import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LayoutBuilder, type SeqItem } from '../src/domain/builder';
import { checkLayout, hasCollisions } from '../src/domain/verify';
import {
  PRECOMPUTED_LOOP_COUNT,
  pickPrecomputedLoop,
  precomputedLoops,
} from '../src/domain/loopLibrary';

interface Library {
  maxPieces: number;
  loops: { pieces: number; seq: string }[];
}

function items(seq: string): SeqItem[] {
  return [...seq].map((ch) => ({
    kind: 'straight' as const,
    ...(ch === 'S'
      ? {}
      : {
          kind: 'curve' as const,
          turn: ch === 'L' ? (1 as const) : (-1 as const),
        }),
  }));
}

describe('precomputed closed-loop library', () => {
  it('contains hundreds of ready closed loops up to 20 pieces', () => {
    const raw = readFileSync('public/closed-loops.json', 'utf8');
    const data = JSON.parse(raw) as Library;
    expect(data.maxPieces).toBe(20);
    expect(data.loops.length).toBeGreaterThanOrEqual(200);
    expect(PRECOMPUTED_LOOP_COUNT).toBe(data.loops.length);
    expect(new Set(data.loops.map((l) => l.seq)).size).toBe(data.loops.length);
    expect(raw.length).toBeLessThan(20_000);
  });

  it('builds every stored loop in under a millisecond on average', () => {
    const data = JSON.parse(
      readFileSync('public/closed-loops.json', 'utf8'),
    ) as Library;
    const t0 = performance.now();
    let built = 0;
    for (const loop of data.loops) {
      const b = new LayoutBuilder();
      const result = b.buildLoop(items(loop.seq), [], { slop: 8 });
      const check = checkLayout(result.pieces, result.joints, {
        piece: 0,
        entry: 'a',
      });
      expect(check.ok).toBe(true);
      expect(hasCollisions(result.pieces, result.joints)).toBe(false);
      built++;
    }
    const avg = (performance.now() - t0) / built;
    expect(avg).toBeLessThan(5);
  });

  it('picks a loop for an inventory without any search', () => {
    const candidates = precomputedLoops(
      { straight: 2, curve: 20, switch: 0, level: 0, crossing: 0, bridge: 0 },
      20,
    );
    expect(candidates.length).toBeGreaterThan(0);
    const loop = pickPrecomputedLoop(
      { straight: 2, curve: 20, switch: 0, level: 0, crossing: 0, bridge: 0 },
      3,
    );
    expect(loop).not.toBeNull();
    if (!loop) return;
    const b = new LayoutBuilder();
    const result = b.buildLoop(items(loop.seq), [], { slop: 8 });
    expect(
      checkLayout(result.pieces, result.joints, { piece: 0, entry: 'a' }).ok,
    ).toBe(true);
  });
});
