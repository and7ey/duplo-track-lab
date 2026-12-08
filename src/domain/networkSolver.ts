import { LayoutBuilder, type BuildResult, type LensSpec, type SeqItem } from './builder';
import { countPieces, totalLengthMm } from './builder';
import {
  checkLayout,
  hasCollisions,
  hasLevelConflict,
  layoutBBox,
  layoutFingerprint,
  type LayoutCheck,
} from './verify';
import type { Inventory, LayoutNameKey, PieceModel } from './types';

export interface NetworkSolverOptions {
  inventory: Inventory;
  target?: number;
  seed?: number;
  attempts?: number;
  timeBudgetMs?: number;
  /** Желаемое число сторон rewrite-многоугольника (3, 4, 6 или 12). */
  sides?: number;
}

export interface NetworkSolution {
  pieces: PieceModel[];
  joints: BuildResult['joints'];
  counts: ReturnType<typeof countPieces>;
  total: number;
  check: LayoutCheck;
  fingerprint: string;
  nameKey: LayoutNameKey;
  seed: number;
  attempts: number;
  shape: string;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number) {
  return min + Math.floor(rng() * (max - min + 1));
}

function countTotal(counts: ReturnType<typeof countPieces>): number {
  return (
    counts.straight +
    counts.curve +
    counts.switch +
    counts.level +
    counts.crossing +
    counts.bridge * 4
  );
}

interface Run {
  start: number;
  length: number;
}

function runsOf(items: SeqItem[]): Run[] {
  const runs: Run[] = [];
  let i = 0;
  while (i < items.length) {
    if (items[i].kind === 'straight' || items[i].kind === 'level') {
      const start = i;
      while (
        i < items.length &&
        (items[i].kind === 'straight' || items[i].kind === 'level')
      ) {
        i++;
      }
      runs.push({ start, length: i - start });
    } else {
      i++;
    }
  }
  return runs;
}

function replaceBridges(
  items: SeqItem[],
  count: number,
  rng: () => number,
): SeqItem[] {
  if (count <= 0) return items;
  const candidates = runsOf(items).filter((r) => r.length >= 8);
  const ranges: { start: number; end: number }[] = [];
  const shuffled = [...candidates].sort(() => rng() - 0.5);
  for (const run of shuffled) {
    if (ranges.length >= count) break;
    const offset = randInt(rng, 0, run.length - 8);
    ranges.push({ start: run.start + offset, end: run.start + offset + 8 });
  }
  if (!ranges.length) return items;
  ranges.sort((a, b) => a.start - b.start);
  const out: SeqItem[] = [];
  let cursor = 0;
  for (const range of ranges) {
    out.push(...items.slice(cursor, range.start));
    out.push({ kind: 'bridge' });
    cursor = range.end;
  }
  out.push(...items.slice(cursor));
  return out;
}

function sideLengths(
  rng: () => number,
  sides: number,
  slots: number,
): number[] {
  if (rng() < 0.65) {
    const v = Math.floor(slots / sides);
    return Array.from({ length: sides }, () => v);
  }
  if (sides === 3) {
    const v = Math.floor(slots / 3);
    return [v, v, v];
  }
  if (sides === 2) {
    const v = Math.floor(slots / 2);
    return [v, v];
  }
  const pairs = sides / 2;
  const weights = Array.from({ length: pairs }, () =>
    Math.max(0.35, 0.6 + rng() * 1.1),
  );
  const sum = weights.reduce((a, b) => a + b, 0);
  const values = weights.map((w) =>
    Math.max(0, Math.floor((slots * w) / sum / 2) * 2),
  );
  return [...values, ...values];
}

function shapeName(sides: number): { shape: string; nameKey: LayoutNameKey } {
  if (sides === 3) return { shape: 'triangle', nameKey: 'triangleLoop' };
  if (sides === 4) return { shape: 'square', nameKey: 'squareLoop' };
  if (sides === 6) return { shape: 'hexagon', nameKey: 'hexLoop' };
  if (sides === 12) return { shape: 'dodecagon', nameKey: 'dodecagon' };
  return { shape: 'stadium', nameKey: 'stadium' };
}

function tryBuild(
  inv: Inventory,
  rng: () => number,
  target: number,
  forcedSides?: number,
): NetworkSolution | null {
  const sidesOptions =
    inv.straight + inv.level >= 8 ? [3, 4, 6, 12] : [3, 4];
  const sides =
    forcedSides && sidesOptions.includes(forcedSides)
      ? forcedSides
      : sidesOptions[randInt(rng, 0, sidesOptions.length - 1)];
  const k = 12 / sides;
  if (!Number.isInteger(k)) return null;
  const slotBudget = inv.straight + inv.level;
  const baseSlots = Math.max(
    0,
    Math.min(
      slotBudget,
      Math.round((target - 12) * (0.75 + rng() * 0.5)),
    ),
  );
  const lengths = sideLengths(rng, sides, baseSlots);
  const items: SeqItem[] = [];
  for (let s = 0; s < sides; s++) {
    for (let c = 0; c < k; c++) items.push({ kind: 'curve', turn: 1 });
    for (let st = 0; st < lengths[s]; st++) items.push({ kind: 'straight' });
  }

  // Мосты вставляем до разъездов: они занимают 8 прямых.
  const bridgeCount = Math.min(
    inv.bridge,
    rng() < 0.5 ? 1 : 2,
    Math.floor(slotBudget / 8),
  );
  let withBridges = replaceBridges(items, bridgeCount, rng);

  // Разъезды: цепочки по 4 прямые, несколько на сторону.
  const maxLenses = Math.min(
    Math.floor(inv.switch / 2),
    Math.floor((inv.curve - 12) / 4),
  );
  const lensTarget =
    maxLenses > 0
      ? randInt(
          rng,
          Math.max(0, maxLenses - 3),
          maxLenses,
        )
      : 0;
  const availableRuns = runsOf(withBridges).filter((r) => r.length >= 4);
  const lenses: LensSpec[] = [];
  if (lensTarget > 0 && availableRuns.length) {
    const order = [...availableRuns].sort(() => rng() - 0.5);
    let placed = 0;
    let round = 0;
    while (placed < lensTarget && round < 20) {
      let progress = false;
      for (const run of order) {
        if (placed >= lensTarget) break;
        const used = lenses.filter(
          (l) =>
            l.index >= run.start && l.index < run.start + run.length,
        ).length;
        if (used >= Math.floor(run.length / 4)) continue;
        lenses.push({ index: run.start + used * 4, count: 4 });
        placed++;
        progress = true;
      }
      if (!progress) break;
      round++;
    }
    lenses.sort((a, b) => a.index - b.index);
  }

  let levelsLeft = inv.level;
  let previousLevel = false;
  let built: BuildResult;
  try {
    built = new LayoutBuilder(() => {
      if (levelsLeft > 0 && !previousLevel) {
        levelsLeft--;
        previousLevel = true;
        return 'level';
      }
      previousLevel = false;
      return 'straight';
    }).buildLoop(withBridges, lenses);
  } catch {
    return null;
  }

  const counts = countPieces(built.pieces);
  if (
    counts.straight > inv.straight ||
    counts.curve > inv.curve ||
    counts.switch > inv.switch ||
    counts.level > inv.level ||
    counts.crossing > inv.crossing ||
    counts.bridge > inv.bridge
  ) {
    return null;
  }
  if (counts.curve < 12) return null;
  if (hasLevelConflict(built.pieces, built.joints)) return null;
  if (hasCollisions(built.pieces, built.joints)) return null;
  const check = checkLayout(built.pieces, built.joints, {
    piece: 0,
    entry: 'a',
  });
  if (!check.ok) return null;
  const total = countTotal(counts);
  const name = shapeName(sides);
  return {
    pieces: built.pieces,
    joints: built.joints,
    counts,
    total,
    check,
    fingerprint: layoutFingerprint(built.pieces),
    nameKey: name.nameKey,
    seed: 0,
    attempts: 0,
    shape: name.shape,
  };
}

export function solveNetwork(
  options: NetworkSolverOptions,
): NetworkSolution | null {
  const attempts = options.attempts ?? 60;
  const target =
    options.target ??
    Math.round(
      options.inventory.straight +
        options.inventory.curve +
        options.inventory.switch +
        options.inventory.level +
        options.inventory.crossing +
        options.inventory.bridge * 4,
    );
  const baseSeed = options.seed ?? (Date.now() & 0x7fffffff);
  const start = Date.now();
  const allShapes =
    options.inventory.straight + options.inventory.level >= 8
      ? [3, 4, 6, 12]
      : [3, 4];
  const requested =
    options.sides && allShapes.includes(options.sides)
      ? options.sides
      : undefined;
  const shapeOptions = requested ? [requested] : allShapes;
  const preferredSides =
    requested ?? allShapes[Math.abs(baseSeed) % allShapes.length];
  let best: NetworkSolution | null = null;
  let bestScore = Infinity;
  // Быстрый детерминированный проход: равные стороны, максимум разъездов,
  // один мост. Гарантирует, что солвер вернёт валидный трек даже при
  // небольшом бюджете времени.
  // Детерминированный проход тоже зависит от seed: иначе форма всегда
  // одна и та же, даже если меняются seed'ы.
  const stableRng = mulberry32(baseSeed);
  for (const sides of shapeOptions) {
    const sol = tryBuild(options.inventory, stableRng, target, sides);
    if (!sol) continue;
    const shapeBonus =
      sol.shape === shapeName(preferredSides).shape ? -50 : 0;
    const score =
      -sol.counts.switch * 10000 +
      Math.abs(sol.total - target) +
      shapeBonus +
      stableRng() * 6;
    if (score < bestScore) {
      bestScore = score;
      best = { ...sol, seed: baseSeed, attempts: 0 };
    }
  }
  // Страховка: если seeded-проход не собрал сеть, пробуем ровный шаблон.
  if (!best) {
    const constRng = () => 0.1;
    for (const sides of shapeOptions) {
      const sol = tryBuild(options.inventory, constRng, target, sides);
      if (!sol) continue;
      best = { ...sol, seed: baseSeed, attempts: 0 };
      break;
    }
  }
  for (let i = 0; i < attempts; i++) {
    if (Date.now() - start > (options.timeBudgetMs ?? 2500)) break;
    const rng = mulberry32((baseSeed + i * 104729) >>> 0);
    const sol = tryBuild(options.inventory, rng, target, requested);
    if (!sol) continue;
    // Максимум стрелок, затем близость к цели. Небольшой бонус
    // предпочитаемой форме делает разные seed визуально разными.
    const shapeBonus =
      sol.shape === shapeName(preferredSides).shape ? -50 : 0;
    const score =
      -sol.counts.switch * 10000 +
      Math.abs(sol.total - target) +
      shapeBonus +
      rng() * 6;
    if (score < bestScore) {
      bestScore = score;
      best = { ...sol, seed: baseSeed + i, attempts: i + 1 };
    }
  }
  return best;
}

export { totalLengthMm, layoutBBox };
