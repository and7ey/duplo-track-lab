import {
  LayoutBuilder,
  countPieces,
  type LensSpec,
  type SeqItem,
} from './builder';
import {
  checkLayout,
  hasCollisions,
  layoutFingerprint,
  type LayoutCheck,
} from './verify';
import type { Counts, Inventory, Joint, PieceModel } from './types';

export interface GraphRewriteSolution {
  pieces: PieceModel[];
  joints: Joint[];
  counts: Counts;
  total: number;
  lenses: number;
  fingerprint: string;
  check: LayoutCheck;
}

function totalOf(counts: Counts): number {
  return (
    counts.straight +
    counts.curve +
    counts.switch +
    counts.level +
    counts.crossing +
    counts.bridge * 4
  );
}

function exceeds(counts: Counts, inv: Inventory): boolean {
  return (
    counts.curve > inv.curve ||
    counts.straight > inv.straight ||
    counts.switch > inv.switch ||
    counts.level > inv.level ||
    counts.crossing > inv.crossing ||
    counts.bridge > inv.bridge
  );
}

/**
 * Замкнутая база с большим числом прямых пробегов: стадион из двух
 * длинных прямых и двух полукругов. В прямые пробеги инкрементально
 * вставляются разъезды (по 2 стрелки и две дуги). Это графовая база
 * «петли на прямых», а не A*-замыкание случайной ломаной.
 */
function buildStadium(
  runLength: number,
  lensPositions: number[],
): { items: SeqItem[]; lenses: LensSpec[] } {
  const items: SeqItem[] = [];
  for (let i = 0; i < runLength; i++) items.push({ kind: 'straight' });
  for (let i = 0; i < 6; i++) items.push({ kind: 'curve', turn: 1 });
  for (let i = 0; i < runLength; i++) items.push({ kind: 'straight' });
  for (let i = 0; i < 6; i++) items.push({ kind: 'curve', turn: 1 });
  return {
    items,
    lenses: lensPositions.map((index) => ({ index, count: 4 })),
  };
}

/**
 * Возвращает несколько замкнутых баз с разной длиной прямых и разным
 * числом вставленных разъездов. Каждый вариант проверяется checkLayout.
 */
export function solveGraphRewrite(
  inv: Inventory,
  seed = 1,
  timeBudgetMs = 4000,
): GraphRewriteSolution[] {
  if (inv.curve < 16 || inv.switch < 2) return [];
  let state = seed >>> 0;
  const rng = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const deadline = Date.now() + timeBudgetMs;
  const out: GraphRewriteSolution[] = [];
  const maxLensesByCurves = Math.floor((inv.curve - 12) / 4);
  const maxLensesBySwitches = Math.floor(inv.switch / 2);
  const maxLenses = Math.min(12, maxLensesByCurves, maxLensesBySwitches);
  if (maxLenses < 1) return [];

  for (let attempt = 0; attempt < 10; attempt++) {
    if (Date.now() > deadline) break;
    // Длина прямого пробега: достаточно для разъездов и не слишком
    // огромная, чтобы стадион не выходил за пределы сцены.
    const maxRun = Math.min(
      28,
      Math.max(8, Math.floor((inv.straight + inv.level) / 2)),
      maxLenses * 4 + 4,
    );
    const runLength =
      8 + Math.floor(rng() * Math.max(1, maxRun - 7));
    const half = Math.floor(maxLenses / 2);
    const topCount = Math.min(
      half + (maxLenses % 2),
      Math.floor(runLength / 4),
    );
    const bottomCount = Math.min(
      half,
      Math.floor(runLength / 4),
    );
    const positions: number[] = [];
    for (let i = 0; i < topCount; i++) {
      positions.push(4 + i * 4);
    }
    const bottomStart = runLength + 6;
    for (let i = 0; i < bottomCount; i++) {
      positions.push(bottomStart + 4 + i * 4);
    }
    if (!positions.length) continue;
    const { items, lenses } = buildStadium(runLength, positions);
    try {
      const built = new LayoutBuilder().buildLoop(items, lenses, {
        slop: 8,
      });
      if (hasCollisions(built.pieces, built.joints)) continue;
      const counts = countPieces(built.pieces);
      if (exceeds(counts, inv)) continue;
      const check = checkLayout(built.pieces, built.joints, {
        piece: 0,
        entry: 'a',
      });
      if (!check.ok) continue;
      out.push({
        pieces: built.pieces,
        joints: built.joints,
        counts,
        total: totalOf(counts),
        lenses: lenses.length,
        fingerprint: layoutFingerprint(built.pieces),
        check,
      });
      if (out.length >= 3) break;
    } catch {
      // Вариант не собрался — пробуем другой.
    }
  }
  return out;
}
