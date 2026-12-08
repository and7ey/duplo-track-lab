import data from '../data/closed-loops.json';
import type { SeqItem } from './builder';
import type { Inventory } from './types';

export interface PrecomputedLoop {
  pieces: number;
  seq: string;
  curves: number;
  straights: number;
}

const LOOPS: PrecomputedLoop[] = data.loops.map((loop) => ({
  pieces: loop.pieces,
  seq: loop.seq,
  curves: [...loop.seq].filter((ch) => ch !== 'S').length,
  straights: [...loop.seq].filter((ch) => ch === 'S').length,
}));

/**
 * Готовые замкнутые петли без поиска. Браузер только выбирает подходящую
 * строку и собирает её через buildLoop — это доли миллисекунды.
 */
export function precomputedLoops(
  inv: Inventory,
  maxPieces: number,
): PrecomputedLoop[] {
  const straightBudget = inv.straight + inv.level;
  return LOOPS.filter(
    (loop) =>
      loop.pieces <= maxPieces &&
      loop.curves <= inv.curve &&
      loop.straights <= straightBudget,
  );
}

export function pickPrecomputedLoop(
  inv: Inventory,
  seed: number,
  maxPieces = 20,
): PrecomputedLoop | null {
  const candidates = precomputedLoops(inv, maxPieces);
  if (!candidates.length) return null;
  // Разные seed — разные петли; стараемся не повторять самую частую.
  return candidates[Math.abs(seed) % candidates.length];
}

export function pickLoopNearTarget(
  inv: Inventory,
  target: number,
  seed: number,
  maxPieces = 20,
): PrecomputedLoop | null {
  const candidates = precomputedLoops(inv, maxPieces);
  if (!candidates.length) return null;
  const scored = candidates
    .map((loop) => ({ loop, diff: Math.abs(loop.pieces - target) }))
    .sort((a, b) => a.diff - b.diff);
  const bestDiff = scored[0].diff;
  const pool = scored
    .filter((x) => x.diff === bestDiff)
    .map((x) => x.loop);
  return pool[Math.abs(seed) % pool.length];
}

export function loopItems(seq: string): SeqItem[] {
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

export const PRECOMPUTED_LOOP_COUNT = LOOPS.length;
