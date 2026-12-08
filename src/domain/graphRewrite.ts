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

/** Замкнутая база: два прямых пробега и два полукруга. */
function buildStadium(
  runLength: number,
  lensPositions: number[],
  inv: Inventory,
  rng: () => number,
): { items: SeqItem[]; lenses: LensSpec[] } {
  const top: SeqItem[] = [];
  for (let i = 0; i < runLength; i++) top.push({ kind: 'straight' });
  // Мост заменяет 8 прямых; ставим его в верхний пробег.
  if (inv.bridge > 0 && runLength >= 12) {
    const at = 4 + Math.floor(rng() * 4);
    top.splice(at, 8, { kind: 'bridge', span: 0 });
  }
  const bottom: SeqItem[] = [];
  for (let i = 0; i < runLength; i++) bottom.push({ kind: 'straight' });
  const items: SeqItem[] = [...top];
  for (let i = 0; i < 6; i++) items.push({ kind: 'curve', turn: 1 });
  items.push(...bottom);
  for (let i = 0; i < 6; i++) items.push({ kind: 'curve', turn: 1 });
  return {
    items,
    lenses: lensPositions.map((index) => ({ index, count: 4 })),
  };
}

function straightRuns(items: SeqItem[]): { start: number; length: number }[] {
  const runs: { start: number; length: number }[] = [];
  let i = 0;
  while (i < items.length) {
    if (items[i].kind !== 'straight') {
      i++;
      continue;
    }
    const start = i;
    while (i < items.length && items[i].kind === 'straight') i++;
    if (i - start >= 4) runs.push({ start, length: i - start });
  }
  return runs;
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
    // Собираем базу заранее, чтобы мост и уровни не попали под lens.
    const probeRng = rng;
    const { items: baseItems } = buildStadium(
      runLength,
      [],
      inv,
      probeRng,
    );
    const runs = straightRuns(baseItems);
    runs.sort(() => rng() - 0.5);
    const lenses: LensSpec[] = [];
    const lensRanges: { start: number; end: number }[] = [];
    let lastEnd = -1;
    for (const run of runs) {
      if (lenses.length >= maxLenses) break;
      const end = run.start + run.length;
      for (
        let at = Math.max(4, run.start);
        at + 3 < end && lenses.length < maxLenses;
        at += 4
      ) {
        if (at <= lastEnd) continue;
        lenses.push({ index: at, count: 4 });
        lensRanges.push({ start: at, end: at + 3 });
        lastEnd = at + 3;
      }
    }
    if (!lenses.length) continue;
    lenses.sort((a, b) => a.index - b.index);
    // Переезды — в оставшихся прямых, не внутри разъездов.
    let levelsUsed = 0;
    if (inv.level > 0) {
      let lastLevel = -2;
      for (let i = 0; i < baseItems.length; i++) {
        if (baseItems[i].kind !== 'straight') continue;
        if (
          lensRanges.some(
            (r) => i >= r.start && i <= r.end,
          )
        ) {
          continue;
        }
        if (i - lastLevel < 2) continue;
        baseItems[i] = { kind: 'level' };
        levelsUsed++;
        lastLevel = i;
        if (levelsUsed >= inv.level) break;
      }
    }
    if (inv.level > 0 && levelsUsed === 0) continue;
    const items = baseItems;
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
