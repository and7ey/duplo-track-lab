import {
  LayoutBuilder,
  type BuildResult,
  type LensSpec,
  type SeqItem,
} from './builder';
import {
  layoutBBox,
  layoutFingerprint,
  nameForLayout,
  checkLayout,
  hasCollisions,
  hasLevelConflict,
  minimumClearance,
  type LayoutCheck,
} from './verify';
import { countPieces } from './builder';
import { rotatePieces } from './transform';
import type { Counts, Inventory, LayoutModel } from './types';

export interface GenerateOptions {
  inventory: Inventory;
  /** 0.25, 0.5, 0.75 или 1. */
  fraction: number;
  /** Отпечатки недавних треков — их стараемся избегать. */
  avoid?: Set<string>;
  seed?: number;
  attempts?: number;
}

export interface GenerateSuccess {
  ok: true;
  layout: LayoutModel;
  check: LayoutCheck;
  target: number;
  tries: number;
  usedSwitches: boolean;
  note?: string;
}

export interface GenerateFailure {
  ok: false;
  reason: string;
  advice: string;
  missingCurves: number;
}

export type GenerateResult = GenerateSuccess | GenerateFailure;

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

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

interface Run {
  start: number;
  length: number;
}

function straightRuns(items: SeqItem[]): Run[] {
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

/** Переставляет половину так, чтобы она начиналась с прямой или левой кривой. */
function rotateStartable(items: SeqItem[]): SeqItem[] {
  for (let shift = 0; shift < items.length; shift++) {
    const candidate = items.slice(shift).concat(items.slice(0, shift));
    const first = candidate[0];
    if (first.kind !== 'curve' || first.turn === 1) return candidate;
  }
  return items;
}

/** Собирает одну половину трека: 6 левых кривых + пары-зигзаги + прямые. */
function makeHalf(
  rng: () => number,
  pairs: number,
  straights: number,
  maxGaps: number,
): SeqItem[] {
  const list: SeqItem[] = [];
  for (let i = 0; i < 6; i++) list.push({ kind: 'curve', turn: 1 });
  for (let i = 0; i < pairs; i++) {
    const at = randInt(rng, 1, list.length);
    if (rng() < 0.5) {
      list.splice(at, 0, { kind: 'curve', turn: -1 }, { kind: 'curve', turn: 1 });
    } else {
      list.splice(at, 0, { kind: 'curve', turn: 1 }, { kind: 'curve', turn: -1 });
    }
  }

  if (straights > 0) {
    const gapCount = Math.min(
      list.length + 1,
      Math.max(1, randInt(rng, 1, Math.min(maxGaps, straights + 1))),
    );
    // Равномерно разбрасываем прямые по выбранным промежуткам,
    // иногда делаем один длинный участок.
    const gaps = new Set<number>();
    while (gaps.size < gapCount) gaps.add(randInt(rng, 0, list.length));
    const sorted = [...gaps].sort((a, b) => a - b);
    const counts = new Array(sorted.length).fill(0);
    let left = straights;
    if (rng() < 0.55) {
      counts[randInt(rng, 0, sorted.length - 1)] = left;
      left = 0;
    } else {
      while (left > 0) {
        counts[randInt(rng, 0, sorted.length - 1)] += 1;
        left--;
      }
    }
    // Вставляем с конца, чтобы индексы не сдвигались.
    for (let g = sorted.length - 1; g >= 0; g--) {
      const at = sorted[g];
      const pieces = counts[g];
      for (let k = 0; k < pieces; k++) {
        list.splice(at, 0, { kind: 'straight' });
      }
    }
  }

  return rotateStartable(list);
}

interface Candidate {
  build: BuildResult;
  counts: Counts;
  total: number;
  fingerprint: string;
  name: string;
  score: number;
  lenses: number;
  startEntry: 'a' | 'stem';
}

function totalOf(counts: Counts): number {
  return counts.straight + counts.curve + counts.switch + counts.level;
}

function exceedsInventory(counts: Counts, inv: Inventory): boolean {
  return (
    counts.straight > inv.straight ||
    counts.curve > inv.curve ||
    counts.switch > inv.switch ||
    counts.level > inv.level
  );
}

function inventoryTotal(inv: Inventory): number {
  return inv.straight + inv.curve + inv.switch + inv.level;
}

/**
 * Главная функция: случайно-направленный поиск замкнутого трека,
 * подходящего под количество деталей и инвентарь.
 */
export function generateLayout(options: GenerateOptions): GenerateResult {
  const inv = options.inventory;
  const target = Math.max(
    0,
    Math.round(
      clamp(options.fraction, 0, 1) * inventoryTotal(inv),
    ),
  );

  if (inv.curve < 12) {
    return {
      ok: false,
      reason:
        inv.curve < 10
          ? 'Для замкнутого круга не хватает кривых.'
          : 'Для замкнутого круга нужно минимум 12 кривых.',
      advice:
        `Добавь ещё ${12 - inv.curve} ${pluralCurves(12 - inv.curve)} — ` +
        'например, из набора с поездом. Из одних стрелок и прямых замкнуть круг не получится.',
      missingCurves: 12 - inv.curve,
    };
  }

  const rng = mulberry32(
    options.seed ?? (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)),
  );
  const attempts = options.attempts ?? 900;
  const avoid = options.avoid ?? new Set<string>();
  const maxPairs = Math.min(4, Math.floor((inv.curve - 12) / 4));
  // Половина может содержать больше прямых, чем поместится в итоговый трек:
  // разъезд заменяет длинный прямой участок и «съедает» его.
  const maxHalfStraights = Math.min(18, inv.straight + inv.level);
  const maxLenses = Math.min(2, Math.floor(inv.switch / 2));

  const candidates: Candidate[] = [];
  let tries = 0;

  const consider = (candidate: Candidate) => {
    candidates.push(candidate);
  };

  for (let attempt = 0; attempt < attempts; attempt++) {
    tries++;
    // Кривые: 12 + 4p. Тянемся к цели, но иногда пробуем соседние варианты.
    let pairs = 0;
    if (maxPairs > 0) {
      const wanted = clamp(Math.round((target - 12) / 8), 0, maxPairs);
      pairs = clamp(wanted + randInt(rng, -1, 1), 0, maxPairs);
    }
    const baseCurves = 12 + 4 * pairs;

    const switchGuess = maxLenses > 0 && rng() < 0.65 ? 2 : 0;
    const wantedHalf = (target - baseCurves - switchGuess) / 2;
    let halfStraights = clamp(
      Math.round(wantedHalf) + randInt(rng, -2, 2),
      0,
      maxHalfStraights,
    );
    if (rng() < 0.12) halfStraights = randInt(rng, 0, maxHalfStraights);

    const half = makeHalf(
      rng,
      pairs,
      halfStraights,
      randInt(rng, 1, 4),
    );
    const items = [...half, ...half];

    // Разъезды на длинных прямых участках.
    const lenses: LensSpec[] = [];
    if (
      maxLenses > 0 &&
      halfStraights >= 1 &&
      rng() < 0.72
    ) {
      const runs = straightRuns(items);
      const usable = runs.filter((r) => r.length >= 4 && r.start > 0);
      if (usable.length) {
        const wanted = Math.min(
          maxLenses,
          rng() < 0.24 ? 2 : 1,
        );
        const shuffled = [...usable].sort(() => rng() - 0.5);
        for (let li = 0; li < wanted; li++) {
          const run = shuffled[li];
          if (!run) break;
          const already = lenses.some(
            (l) =>
              run.start < l.index + l.count &&
              l.index < run.start + run.length,
          );
          if (already) continue;
          const maxCount = run.length;
          // Чаще берём весь участок: так разъезд выглядит аккуратнее.
          const count =
            rng() < 0.6
              ? maxCount
              : randInt(rng, 4, maxCount);
          lenses.push({ index: run.start, count });
        }
        lenses.sort((a, b) => a.index - b.index);
      }
    }

    let built: BuildResult;
    try {
      // Переезды геометрически равны прямой — пусть займут место в треке.
      let levelsLeft = inv.level;
      built = new LayoutBuilder(() => {
        if (levelsLeft > 0) {
          levelsLeft--;
          return 'level';
        }
        return 'straight';
      }).buildLoop(items, lenses);
    } catch {
      continue;
    }
    const counts = countPieces(built.pieces);
    if (exceedsInventory(counts, inv)) continue;
    if (counts.curve < 12) continue;
    if (hasLevelConflict(built.pieces, built.joints)) continue;

    if (hasCollisions(built.pieces, built.joints)) continue;

    // Вытянутые треки кладём горизонтально — так лучше видно на экране.
    const rawBox = layoutBBox(built.pieces);
    if (rawBox.maxY - rawBox.minY > rawBox.maxX - rawBox.minX) {
      rotatePieces(built.pieces, built.joints, 90);
    }

    const total = totalOf(counts);
    const fp = layoutFingerprint(built.pieces);
    const bbox = layoutBBox(built.pieces);
    const w = bbox.maxX - bbox.minX;
    const h = bbox.maxY - bbox.minY;
    const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h));

    let score = Math.abs(total - target) * 6;
    if (total < target) score += (target - total) * 1.5;
    if (counts.switch === 0 && inv.switch >= 2) score += 3;
    if (counts.switch > 0) score -= 1.5;
    score += Math.max(0, aspect - 2.6) * 6;
    if (Math.min(w, h) < 480) score += (480 - Math.min(w, h)) * 0.02;
    // Немного поощряем использование переездов, если они есть.
    if (counts.level > 0 && inv.level > 0) score -= 0.2;
    // Свежесть: не повторяем недавние треки.
    if (avoid.has(fp)) score += 400;
    score += rng() * 0.9;

    consider({
      build: built,
      counts,
      total,
      fingerprint: fp,
      name: nameForLayout(built.pieces, bbox, 1),
      score,
      lenses: lenses.length,
      startEntry: 'a',
    });
  }

  // Двойная петля — отдельное семейство для случая «много кривых, нет прямых».
  if (inv.curve >= 20 && inv.switch >= 2) {
    tries++;
    try {
      const built = new LayoutBuilder().buildTeardrop();
      const counts = countPieces(built.pieces);
      if (!exceedsInventory(counts, inv)) {
        const total = totalOf(counts);
        const rawBox = layoutBBox(built.pieces);
        if (rawBox.maxY - rawBox.minY > rawBox.maxX - rawBox.minX) {
          rotatePieces(built.pieces, built.joints, 90);
        }
        if (
          !hasLevelConflict(built.pieces, built.joints) &&
          !hasCollisions(built.pieces, built.joints)
        ) {
          const fp = layoutFingerprint(built.pieces);
          let score = Math.abs(total - target) * 6;
          if (avoid.has(fp)) score += 400;
          score += 2.5;
          consider({
            build: built,
            counts,
            total,
            fingerprint: fp,
            name: 'Двойная петля',
            score,
            lenses: 0,
            startEntry: 'stem',
          });
        }
      }
    } catch {
      // Игнорируем: семейство может не подойти.
    }
  }

  if (!candidates.length) {
    return {
      ok: false,
      reason: 'Не удалось собрать замкнутый трек из этих деталей.',
      advice:
        'Попробуй добавить несколько прямых или кривых. Для разъезда со стрелками нужно минимум четыре прямых подряд.',
      missingCurves: 0,
    };
  }

  // Полную проверку (маршрут, связность, зазоры) делаем только для лучших
  // кандидатов — так генерация остаётся быстрой.
  candidates.sort((a, b) => a.score - b.score);
  let chosen: Candidate | null = null;
  let chosenCheck: LayoutCheck | null = null;
  for (const candidate of candidates.slice(0, 24)) {
    const check = checkLayout(
      candidate.build.pieces,
      candidate.build.joints,
      { piece: 0, entry: candidate.startEntry },
    );
    if (check.ok) {
      chosen = candidate;
      chosenCheck = check;
      break;
    }
  }

  if (!chosen || !chosenCheck) {
    return {
      ok: false,
      reason: 'Не удалось собрать замкнутый трек из этих деталей.',
      advice:
        'Попробуй добавить несколько прямых или кривых: иногда для замыкания не хватает пары деталей.',
      missingCurves: 0,
    };
  }

  const bbox = layoutBBox(chosen.build.pieces);
  const layout: LayoutModel = {
    pieces: chosen.build.pieces,
    joints: chosen.build.joints,
    counts: chosen.counts,
    total: chosen.total,
    bbox,
    fingerprint: chosen.fingerprint,
    name: nameForLayout(chosen.build.pieces, bbox, chosenCheck.lapsToCover),
    lapsToCover: chosenCheck.lapsToCover,
    startEntry: chosen.startEntry,
  };

  let note: string | undefined;
  const unusedStraights =
    inv.straight + inv.level - chosen.counts.straight - chosen.counts.level;
  const unusedCurves = inv.curve - chosen.counts.curve;
  const unusedSwitches = inv.switch - chosen.counts.switch;
  if (chosen.total > target) {
    note = `Замкнутый трек начинается с 12 деталей — используем ${chosen.total}.`;
  } else if (chosen.total < target) {
    note = `Получилось ${chosen.total} из ${target} деталей — ближайший замкнутый трек из этого набора.`;
  } else if (
    unusedStraights + unusedCurves + unusedSwitches > 0 &&
    options.fraction >= 1
  ) {
    const bits: string[] = [];
    if (unusedCurves > 0) bits.push(`${unusedCurves} крив.`);
    if (unusedStraights > 0) bits.push(`${unusedStraights} прям.`);
    if (unusedSwitches > 0) bits.push(`${unusedSwitches} стрелк.`);
    note = `Останется в коробке: ${bits.join(', ')} — трек замкнут, лишние детали не нужны.`;
  }

  const clearance = minimumClearance(chosen.build.pieces, chosen.build.joints);
  if (clearance < 65 && clearance > 0) {
    note = (note ? note + ' ' : '') + 'Ветки проходят близко — проверь зазор на полу.';
  }

  return {
    ok: true,
    layout,
    check: chosenCheck,
    target,
    tries,
    usedSwitches: chosen.counts.switch > 0,
    note,
  };
}

function pluralCurves(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'кривую';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'кривые';
  return 'кривых';
}

export function expectedTarget(inv: Inventory, fraction: number): number {
  return Math.round(inventoryTotal(inv) * fraction);
}

export function recommendation(inv: Inventory): string | null {
  if (inv.curve < 12) {
    return `Не хватает ${12 - inv.curve} кривых для замкнутого круга.`;
  }
  if (inv.switch >= 2 && inv.straight + inv.level < 4 && inv.curve < 20) {
    return 'Стрелки пока некуда поставить: для разъезда нужно 4 прямые подряд.';
  }
  return null;
}
