import {
  LayoutBuilder,
  type BuildResult,
  type LensSpec,
  type SeqItem,
} from './builder';
import {
  layoutBBox,
  layoutFingerprint,
  nameKeyForLayout,
  checkLayout,
  countBridgeOverpasses,
  hasCollisions,
  hasLevelConflict,
  minimumClearance,
  type LayoutCheck,
} from './verify';
import { countPieces } from './builder';
import { solveNetwork } from './networkSolver';
import { solvePortGraph } from './portSolver';
import { solveMatching, type MatchingSolution } from './matchingSolver';
import { solveTheta } from './thetaSolver';
import { solveGraphRewrite } from './graphRewrite';
import { solveWyeGraph } from './wyeTree';
import { solveRingGraph } from './wyeRing';
import { solveGeneralGraph } from './graphSolver';
import { solveRandomGraph } from './randomGraph';
import { pickLoopNearTarget, loopItems } from './loopLibrary';
import { pickGalleryLayout } from './gallery';
import { solveV2Many, solveV2BridgeLayout } from '../engine/wye';
import { solveThetaChord, type ThetaChordSolution } from './thetaChord';
import { synthesizeReverse } from '../engine/reverseBuild';
import { solveNetworkDfs } from '../engine/networkDfs';
import { solveCrossingNetworks, type CrossingSolution } from '../engine/crossing';
import type {
  SearchFamily,
  SearchPhase,
  SearchProgress,
  SearchProgressHandler,
} from './searchProgress';
import { rotatePieces } from './transform';
import {
  countUnit,
  layoutName,
  t,
  type Lang,
} from '../i18n';
import type {
  Counts,
  Inventory,
  LayoutModel,
  LayoutNameKey,
} from './types';

export interface GenerateOptions {
  inventory: Inventory;
  /** 0.25, 0.5, 0.75 или 1. */
  fraction: number;
  /** Отпечатки недавних треков — их стараемся избегать. */
  avoid?: Set<string>;
  /** Все отпечатки истории — чтобы понимать, что форма уже была. */
  seen?: Set<string>;
  /** Был ли уже простой овал 12 кривых + 2 прямые. */
  seenSimpleOval?: boolean;
  lang?: Lang;
  /** Собрать именно путепровод, если он помещается. */
  preferOverpass?: boolean;
  /** Приоритет сетей с хордами/разъездами. */
  preferChords?: boolean;
  /** Сколько раз каждая форма уже встречалась в истории. */
  nameKeyCounts?: Record<string, number>;
  /** Максимальное количество деталей среди сохранённых треков. */
  maxSeenTotal?: number;
  /** Приоритет максимального числа стрелок (по умолчанию включён). */
  maximizeSwitches?: boolean;
  /** Использовать rewrite-солвер сетей (по умолчанию при наличии стрелок). */
  useSolver?: boolean;
  /** Использовать порт-графовый солвер (dogbone/восьмёрка). */
  usePortSolver?: boolean;
  /** Бюджет общего matching-поиска, мс. */
  matchingTimeBudgetMs?: number;
  /** Бюджет свободного роста random-движка, мс. */
  randomTimeBudgetMs?: number;
  /** Сколько стрелок было в предыдущем треке (для чередования размера). */
  previousSwitchCount?: number;
  /** Принудительно выбрать crossing-сеть (для UI-регрессии). */
  forceCrossing?: boolean;
  /** Принудительно выбрать точную 3D-сеть с мостом. */
  forceBridge?: boolean;
  /** Включить полный обратный решатель по развязкам. */
  reverseJunctions?: boolean;
  /** Собрать трек обратным синтезом по плану развязок. */
  reverseSynthesis?: boolean;
  /** Колбэк реального прогресса: снимки собираемой сети. */
  onProgress?: SearchProgressHandler;
  /** Только общий поиск по портам, без шаблонных семейств. */
  generalOnly?: boolean;
  /** Ротация интересных семейств; можно отключить для строгой цели. */
  variety?: boolean;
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
  /** Форма выбрана ротацией интересных семейств. */
  varietyPick?: boolean;
  /** Форма уже была в истории или исчерпана (простой овал). */
  repeated: boolean;
  repeatKind?: 'history' | 'simple-oval';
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
  spread = false,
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
    if (!spread && rng() < 0.55) {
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
  nameKey: LayoutNameKey;
  score: number;
  lenses: number;
  overpasses: number;
  startEntry: 'a' | 'stem';
  flexMm?: number;
  bridgeSpan?: number;
  solver?: boolean;
  solverKind?: 'port' | 'rewrite' | 'theta' | 'graph' | 'wye' | 'random' | 'library' | 'gallery' | 'v2';
  matching?: boolean;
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

function exceedsInventory(counts: Counts, inv: Inventory): boolean {
  return (
    counts.straight > inv.straight ||
    counts.curve > inv.curve ||
    counts.switch > inv.switch ||
    counts.level > inv.level ||
    counts.crossing > (inv.crossing ?? 0) ||
    counts.bridge > inv.bridge
  );
}

function inventoryTotal(inv: Inventory): number {
  return (
    inv.straight +
    inv.curve +
    inv.switch +
    inv.level +
    (inv.crossing ?? 0) +
    inv.bridge * 4
  );
}

/** Заменяет 8 подряд идущих прямых на один комплект моста. */
function insertBridges(
  items: SeqItem[],
  maxBridges: number,
  rng: () => number,
): { items: SeqItem[]; used: number } {
  if (maxBridges <= 0) return { items, used: 0 };
  const runs = straightRuns(items).filter((r) => r.length >= 8);
  if (!runs.length) return { items, used: 0 };
  const shuffled = [...runs].sort(() => rng() - 0.5);
  const ranges: { start: number; end: number }[] = [];
  for (const run of shuffled) {
    if (ranges.length >= maxBridges) break;
    const offset = randInt(rng, 0, run.length - 8);
    ranges.push({ start: run.start + offset, end: run.start + offset + 8 });
  }
  if (!ranges.length) return { items, used: 0 };
  ranges.sort((a, b) => a.start - b.start);
  const out: SeqItem[] = [];
  let cursor = 0;
  for (const range of ranges) {
    out.push(...items.slice(cursor, range.start));
    out.push({ kind: 'bridge' });
    cursor = range.end;
  }
  out.push(...items.slice(cursor));
  return { items: out, used: ranges.length };
}

/**
 * Режим «только поиск»: не используем готовые семейства, а запускаем
 * несколько стохастических стратегий — open-port matching и rewrite-сеть —
 * и выбираем лучшую валидную сеть с учётом истории. Это ответ на запрос
 * «полностью произвольные треки».
 */
interface V2Like {
  pieces: MatchingSolution['pieces'];
  joints: MatchingSolution['joints'];
  counts: Counts;
  total: number;
  fingerprint: string;
  check: LayoutCheck;
  flexMm?: number;
  startEntry?: 'a' | 'stem';
  nameKey?: LayoutNameKey;
  overpasses?: number;
}

function thetaChordSuccess(
  chord: ThetaChordSolution,
  lang: Lang,
  target: number,
  options: GenerateOptions,
): GenerateSuccess {
  const bbox = layoutBBox(chord.pieces);
  return {
    ok: true,
    layout: {
      pieces: chord.pieces,
      joints: chord.joints,
      counts: chord.counts,
      total: chord.total,
      bbox,
      fingerprint: chord.fingerprint,
      name: layoutName(lang, 'chord', ''),
      nameKey: 'chord',
      overpasses: 0,
      source: 'solver',
      solverKind: 'chord',
      matching: false,
      lapsToCover: chord.check.lapsToCover,
      startEntry: 'stem',
    },
    check: chord.check,
    target,
    tries: 1,
    usedSwitches: true,
    repeated: options.seen?.has(chord.fingerprint) ?? false,
    repeatKind: options.seen?.has(chord.fingerprint)
      ? 'history'
      : undefined,
    note: t(lang, 'gen.note.chord'),
  };
}

function crossingSuccess(
  crossing: CrossingSolution,
  lang: Lang,
  target: number,
  tries: number,
  options: GenerateOptions,
): GenerateSuccess {
  const bbox = layoutBBox(crossing.pieces);
  return {
    ok: true,
    layout: {
      pieces: crossing.pieces,
      joints: crossing.joints,
      counts: crossing.counts,
      total: crossing.total,
      bbox,
      fingerprint: crossing.fingerprint,
      name: layoutName(lang, 'switchWeb', ''),
      nameKey: 'switchWeb',
      overpasses: 0,
      source: 'solver',
      solverKind: 'v2',
      matching: false,
      lapsToCover: crossing.check.lapsToCover,
      startEntry: 'a',
      ...(crossing.forcedMm ? { flexMm: crossing.forcedMm } : {}),
    },
    check: crossing.check,
    target,
    tries,
    usedSwitches: crossing.counts.switch > 0,
    repeated: options.seen?.has(crossing.fingerprint) ?? false,
    repeatKind: options.seen?.has(crossing.fingerprint)
      ? 'history'
      : undefined,
    note: t(lang, 'gen.note.crossing', {
      mm: crossing.forcedMm.toFixed(1),
    }),
  };
}

function generateGeneralOnly(options: GenerateOptions): GenerateResult {
  const inv = options.inventory;
  const lang = options.lang ?? 'ru';
  const target = Math.max(
    0,
    Math.round(clamp(options.fraction, 0, 1) * inventoryTotal(inv)),
  );
  if (inv.switch < 2) {
    // Без стрелок произвольная сеть сводится к обычной замкнутой петле:
    // отдаём её шаблонному пути, чтобы не требовать стрелки.
    return generateLayout({
      ...options,
      generalOnly: false,
      inventory: { ...inv, crossing: 0, bridge: 0 },
    });
  }
  const avoid = options.avoid ?? new Set<string>();
  const historyCount = Object.values(
    options.nameKeyCounts ?? {},
  ).reduce((sum, n) => sum + n, 0);
  // Seed привязан к числу треков в истории: каждая следующая генерация
  // начинает с другого места, поэтому формы чередуются, а не повторяются.
  const baseSeed = options.seed ?? historyCount + 1;
  if (options.reverseSynthesis) {
    const synth = synthesizeReverse(
      {
        switch: inv.switch,
        curve: inv.curve,
        straight: inv.straight + inv.level,
        crossing: inv.crossing,
      },
      {
        root: 'wye',
        minSwitches: 0,
        maxNodes: 50000,
        timeMs: Math.min(2500, options.matchingTimeBudgetMs ?? 2500),
        horizon: 10,
        seed: baseSeed,
      },
    );
    if (synth) {
      const bbox = layoutBBox(synth.pieces);
      const layout: LayoutModel = {
        pieces: synth.pieces,
        joints: synth.joints,
        counts: synth.counts,
        total: synth.total,
        bbox,
        fingerprint: synth.fingerprint,
        name: layoutName(lang, 'switchWeb', ''),
        nameKey: 'switchWeb',
        overpasses: 0,
        source: 'solver',
        solverKind: 'v2',
        matching: false,
        lapsToCover: synth.check.lapsToCover,
        startEntry: 'stem',
      };
      return {
        ok: true,
        layout,
        check: synth.check,
        target,
        tries: synth.nodes,
        usedSwitches: synth.counts.switch > 0,
        repeated: options.seen?.has(synth.fingerprint) ?? false,
        repeatKind: options.seen?.has(synth.fingerprint)
          ? 'history'
          : undefined,
        note: t(lang, 'gen.note.reverse'),
      };
    }
  }
  if (!options.forceCrossing && !options.forceBridge) {
    const moodSeed =
      options.seed ??
      ((Date.now() ^ (historyCount * 2654435761)) >>> 0);
    const mood = moodSeed % 10;
    if (
      mood < 3 &&
      inv.crossing >= 1 &&
      inv.curve >= 24 &&
      inv.straight >= 2
    ) {
      const crossings = solveCrossingNetworks(inv, {
        maxResults: 4,
        maxDepth: 16,
        maxGap: 5,
        timeMs: 1400,
        seed: moodSeed,
      });
      if (crossings.length) {
        return crossingSuccess(
          crossings[moodSeed % crossings.length],
          lang,
          target,
          crossings.length,
          options,
        );
      }
    }
    if (
      mood >= 3 &&
      mood < 5 &&
      inv.bridge >= 1 &&
      inv.crossing >= 1 &&
      inv.straight + inv.level >= 8
    ) {
      const bridge = generateLayout({
        ...options,
        generalOnly: false,
        preferOverpass: true,
        seed: moodSeed,
      });
      if (bridge.ok && bridge.layout.counts.bridge > 0) return bridge;
    }
    if (mood >= 5 && mood < 9 && inv.switch >= 2 && inv.curve >= 20) {
      const thetaChord = solveThetaChord(inv, moodSeed, options.avoid);
      if (thetaChord) {
        return thetaChordSuccess(thetaChord, lang, target, options);
      }
      const chord = generateLayout({
        ...options,
        generalOnly: false,
        preferChords: true,
        inventory: { ...inv, crossing: 0, bridge: 0 },
        seed: moodSeed,
      });
      if (
        chord.ok &&
        (chord.layout.nameKey === 'passingLoop' ||
          chord.layout.nameKey === 'doublePassingLoop')
      ) {
        return chord;
      }
    }
  }
  const dfsSolutions =
    (inv.switch >= 12 && inv.curve >= 30) ||
    (inv.crossing >= 1 && inv.switch >= 3 && inv.curve >= 20)
      ? solveNetworkDfs(inv, {
          maxPieces: 100,
          maxNodes: 50000,
          maxResults: 4,
          timeMs: Math.min(2200, options.matchingTimeBudgetMs ?? 2200),
          seed: baseSeed,
          reverseJunctions: options.reverseJunctions,
          reverseNodes: 1500,
          reverseTimeMs: 15,
        })
      : [];
  const v2Solutions: V2Like[] = dfsSolutions.slice();
  if (
    !v2Solutions.length ||
    Math.max(...v2Solutions.map((x) => x.counts.switch)) < 12
  ) {
    const extra = solveV2Many(
      inv,
      baseSeed,
      Math.min(2600, options.matchingTimeBudgetMs ?? 2600),
    );
    const have = new Set(v2Solutions.map((x) => x.fingerprint));
    for (const solution of extra) {
      if (have.has(solution.fingerprint)) continue;
      have.add(solution.fingerprint);
      v2Solutions.push(solution);
    }
  }
  if (options.forceCrossing && inv.crossing >= 1 && inv.curve >= 24 && inv.straight >= 2) {
    const crossings = solveCrossingNetworks(inv, {
      maxResults: 4,
      maxDepth: 16,
      maxGap: 5,
      timeMs: Math.min(1800, options.matchingTimeBudgetMs ?? 1800),
      seed: baseSeed,
    });
    for (const crossing of crossings) {
      if (v2Solutions.some((x) => x.fingerprint === crossing.fingerprint)) {
        continue;
      }
      v2Solutions.push({
        pieces: crossing.pieces,
        joints: crossing.joints,
        counts: crossing.counts,
        total: crossing.total,
        fingerprint: crossing.fingerprint,
        check: crossing.check,
        flexMm: crossing.forcedMm,
        startEntry: 'a',
      });
    }
  }
  if (inv.bridge >= 1 && inv.switch >= 12 && inv.curve >= 20) {
    const bridge = solveV2BridgeLayout(inv);
    if (
      bridge &&
      !v2Solutions.some((x) => x.fingerprint === bridge.fingerprint)
    ) {
      v2Solutions.push({
        pieces: bridge.pieces,
        joints: bridge.joints,
        counts: bridge.counts,
        total: bridge.total,
        fingerprint: bridge.fingerprint,
        check: bridge.check,
        startEntry: 'stem',
        nameKey: 'bridge',
        overpasses: 0,
      });
    }
  }
  if (options.forceCrossing) {
    const crossing = v2Solutions.find((x) => x.counts.crossing > 0);
    if (crossing) {
      const bbox = layoutBBox(crossing.pieces);
      return {
        ok: true,
        layout: {
          pieces: crossing.pieces,
          joints: crossing.joints,
          counts: crossing.counts,
          total: crossing.total,
          bbox,
          fingerprint: crossing.fingerprint,
          name: layoutName(lang, 'switchWeb', ''),
          nameKey: 'switchWeb',
          overpasses: 0,
          source: 'solver',
          solverKind: 'v2',
          matching: false,
          lapsToCover: crossing.check.lapsToCover,
          startEntry: 'a',
          ...(crossing.flexMm ? { flexMm: crossing.flexMm } : {}),
        },
        check: crossing.check,
        target,
        tries: v2Solutions.length,
        usedSwitches: false,
        repeated: options.seen?.has(crossing.fingerprint) ?? false,
        repeatKind: options.seen?.has(crossing.fingerprint)
          ? 'history'
          : undefined,
        note: t(lang, 'gen.note.crossing', {
          mm: (crossing.flexMm ?? 0).toFixed(1),
        }),
      };
    }
  }
  if (options.forceBridge) {
    const bridge = solveV2BridgeLayout(inv);
    if (bridge) {
      const bbox = layoutBBox(bridge.pieces);
      return {
        ok: true,
        layout: {
          pieces: bridge.pieces,
          joints: bridge.joints,
          counts: bridge.counts,
          total: bridge.total,
          bbox,
          fingerprint: bridge.fingerprint,
          name: layoutName(lang, 'bridge', ''),
          nameKey: 'bridge',
          overpasses: 0,
          source: 'solver',
          solverKind: 'v2',
          matching: false,
          lapsToCover: bridge.check.lapsToCover,
          startEntry: 'stem',
        },
        check: bridge.check,
        target,
        tries: v2Solutions.length,
        usedSwitches: bridge.counts.switch > 0,
        repeated: false,
        note: t(lang, 'gen.note.bridge3d'),
      };
    }
  }
  // Если есть обычные сети без пересечения, не подмешиваем восьмёрки:
  // crossing остаётся явным режимом (?crossing=1) или последним fallback'ом.
  const nonCrossing = v2Solutions.filter((x) => x.counts.crossing === 0);
  const selectionPool = nonCrossing.length ? nonCrossing : v2Solutions;
  if (selectionPool.length) {
    // Чередуем размер сети v2, а не всегда берём максимум.
    const groups = new Map<number, typeof selectionPool>();
    for (const solution of selectionPool) {
      const list = groups.get(solution.counts.switch) ?? [];
      list.push(solution);
      groups.set(solution.counts.switch, list);
    }
    const keys = [...groups.keys()].sort((a, b) => a - b);
    let offset = Math.abs(baseSeed) % keys.length;
    if (options.previousSwitchCount !== undefined && keys.length > 1) {
      const at = keys.indexOf(options.previousSwitchCount);
      if (at >= 0) offset = (at + 1) % keys.length;
    }
    let chosen = null;
    for (let step = 0; step < keys.length; step++) {
      const list = groups.get(keys[(offset + step) % keys.length])!;
      const fresh = list.filter((x) => !avoid.has(x.fingerprint));
      const pool = (fresh.length ? fresh : list)
        .slice()
        .sort((a, b) => b.total - a.total);
      const groupKey = keys[(offset + step) % keys.length];
      chosen =
        groupKey === 0 && pool.length > 1
          ? pool[Math.abs(baseSeed + step) % pool.length]
          : pool[0];
      if (!avoid.has(chosen.fingerprint)) break;
    }
    if (chosen) {
      const bbox = layoutBBox(chosen.pieces);
      const layout: LayoutModel = {
        pieces: chosen.pieces,
        joints: chosen.joints,
        counts: chosen.counts,
        total: chosen.total,
        bbox,
        fingerprint: chosen.fingerprint,
        name: layoutName(lang, chosen.nameKey ?? 'switchWeb', ''),
        nameKey: chosen.nameKey ?? 'switchWeb',
        overpasses: chosen.overpasses ?? 0,
        source: 'solver',
        solverKind: 'v2',
        matching: false,
        lapsToCover: chosen.check.lapsToCover,
        startEntry: chosen.startEntry ?? 'stem',
        ...(chosen.flexMm ? { flexMm: chosen.flexMm } : {}),
      };
      return {
        ok: true,
        layout,
        check: chosen.check,
        target,
        tries: v2Solutions.length,
        usedSwitches: chosen.counts.switch > 0,
        repeated: options.seen?.has(chosen.fingerprint) ?? false,
        repeatKind: options.seen?.has(chosen.fingerprint)
          ? 'history'
          : undefined,
        note:
          chosen.flexMm !== undefined
            ? t(lang, 'gen.note.crossing', { mm: chosen.flexMm.toFixed(1) })
            : t(lang, 'gen.note.v2'),
      };
    }
  }
  const gallery = pickGalleryLayout(
    inv,
    baseSeed,
    options.previousSwitchCount,
  );
  if (gallery && !avoid.has(gallery.fingerprint)) {
    const check = checkLayout(gallery.pieces, gallery.joints, {
      piece: 0,
      entry: 'stem',
    });
    if (check.ok && !hasCollisions(gallery.pieces, gallery.joints)) {
      const bbox = layoutBBox(gallery.pieces);
      options.onProgress?.({
        seq: 1,
        batch: 1,
        attempt: 1,
        phase: 'stage',
        family: 'gallery',
        pieces: [],
        joints: [],
        openPorts: [],
        counts: countPieces([]),
        total: 0,
      });
      options.onProgress?.({
        seq: 2,
        batch: 1,
        attempt: 1,
        phase: 'candidate',
        family: 'gallery',
        pieces: gallery.pieces,
        joints: gallery.joints,
        openPorts: [],
        counts: gallery.counts,
        total: gallery.total,
      });
      const layout: LayoutModel = {
        pieces: gallery.pieces,
        joints: gallery.joints,
        counts: gallery.counts,
        total: gallery.total,
        bbox,
        fingerprint: gallery.fingerprint,
        name: layoutName(lang, 'switchWeb', ''),
        nameKey: 'switchWeb',
        overpasses: 0,
        source: 'solver',
        solverKind: 'gallery',
        matching: false,
        lapsToCover: check.lapsToCover,
        startEntry: 'stem',
      };
      return {
        ok: true,
        layout,
        check,
        target,
        tries: 1,
        usedSwitches: true,
        repeated: options.seen?.has(gallery.fingerprint) ?? false,
        repeatKind: options.seen?.has(gallery.fingerprint)
          ? 'history'
          : undefined,
        note: t(lang, 'gen.note.gallery'),
      };
    }
  }

  // Для больших наборов с мостами/переездами сначала запускаем rewrite:
  // switch-matching упирается в 8 портов и не использует эти детали.
  const heavy =
    inv.bridge > 0 ||
    inv.level > 0 ||
    inventoryTotal(inv) >= 100;
  const deadline =
    Date.now() +
    Math.max(3000, options.matchingTimeBudgetMs ?? (heavy ? 9000 : 6000));

  interface GeneralPick {
    pieces: MatchingSolution['pieces'];
    joints: MatchingSolution['joints'];
    counts: Counts;
    total: number;
    check: LayoutCheck;
    fingerprint: string;
    nameKey: LayoutNameKey;
    startEntry: 'a' | 'stem';
    solverKind: 'port' | 'rewrite' | 'graph' | 'wye' | 'random' | 'library' | 'gallery' | 'v2';
    matching: boolean;
    wyeWyes?: number;
    wyeMode?: string;
  }

  let best: GeneralPick | null = null;
  let bestScore = Infinity;
  let tries = 0;

  const scoreOf = (pick: GeneralPick): number => {
    let score = Math.abs(pick.total - target) * 6;
    if (pick.total < target) {
      score += (target - pick.total) * 1.5;
    }
    score -= pick.counts.switch * 10;
    // История важнее близости к цели: иначе режим повторяет один и тот же
    // вариант, хотя поиск умеет собирать разные сети.
    if (avoid.has(pick.fingerprint)) score += 120;
    return score;
  };

  const remember = (pick: GeneralPick) => {
    // По умолчанию не подмешиваем X-сети: они доступны через ?crossing=1.
    if (pick.counts.crossing > 0 && !options.forceCrossing) return;
    const score = scoreOf(pick);
    if (score < bestScore) {
      bestScore = score;
      best = pick;
    }
  };

  let randomFound = false;
  if (inv.switch >= 12 && inv.curve >= 30) {
    const solutions = solveRandomGraph(
      inv,
      options.seed ?? baseSeed,
      options.randomTimeBudgetMs ?? 8000,
    );
    const picks: GeneralPick[] = solutions.map((solution) => ({
      pieces: solution.pieces,
      joints: solution.joints,
      counts: solution.counts,
      total: solution.total,
      check: solution.check,
      fingerprint: solution.fingerprint,
      nameKey: 'switchWeb',
      startEntry: 'stem',
      solverKind: 'random',
      matching: false,
      wyeWyes: solution.wyes,
      wyeMode: solution.mode,
    }));
    if (picks.length) {
      randomFound = true;
      // Чередуем размер сети (12/18/24 стрелки), а не всегда берём максимум.
      const groups = new Map<number, GeneralPick[]>();
      for (const pick of picks) {
        const list = groups.get(pick.counts.switch) ?? [];
        list.push(pick);
        groups.set(pick.counts.switch, list);
      }
      const keys = [...groups.keys()].sort((a, b) => a - b);
      let offset = Math.abs(baseSeed) % keys.length;
      const previous = options.previousSwitchCount;
      if (previous !== undefined && keys.length > 1) {
        const at = keys.indexOf(previous);
        if (at >= 0) offset = (at + 1) % keys.length;
      }
      let chosen: GeneralPick | null = null;
      for (let step = 0; step < keys.length; step++) {
        const list = groups.get(keys[(offset + step) % keys.length])!;
        const fresh = list.filter((p) => !avoid.has(p.fingerprint));
        const pool = (fresh.length ? fresh : list)
          .slice()
          .sort((a, b) => scoreOf(a) - scoreOf(b));
        chosen = pool[0];
        if (!avoid.has(chosen.fingerprint)) break;
      }
      if (chosen) {
        best = chosen;
        bestScore = scoreOf(chosen);
      }
    }
  }

  let wyeFound = randomFound;
  if (!wyeFound && inv.switch >= 12 && inv.curve >= 24) {
    const wyePicks: GeneralPick[] = [];
    const collect = (solutions: ReturnType<typeof solveWyeGraph>) => {
      for (const solution of solutions) {
        wyePicks.push({
          pieces: solution.pieces,
          joints: solution.joints,
          counts: solution.counts,
          total: solution.total,
          check: solution.check,
          fingerprint: solution.fingerprint,
          nameKey: 'switchWeb',
          startEntry: 'stem',
          solverKind: 'wye',
          matching: false,
          wyeWyes: solution.wyes,
          wyeMode: solution.mode,
        });
      }
    };
    if (inv.switch >= 12 && inv.curve >= 30) {
      for (let i = 0; i < 2; i++) {
        if (Date.now() > deadline) break;
        tries++;
        collect(
          solveWyeGraph(
            inv,
            (options.seed ?? baseSeed) + i * 104729,
            1800,
          ),
        );
      }
    }
    if (inv.switch >= 18 && inv.curve >= 24) {
      for (let i = 0; i < 2; i++) {
        if (Date.now() > deadline) break;
        tries++;
        collect(
          solveRingGraph(
            inv,
            (options.seed ?? baseSeed) + i * 15485863,
            1400,
          ),
        );
      }
    }
    if (inv.switch >= 12 && inv.curve >= 18) {
      for (let i = 0; i < 2; i++) {
        if (Date.now() > deadline) break;
        tries++;
        collect(
          solveGeneralGraph(
            inv,
            (options.seed ?? baseSeed) + i * 32452843,
            1600,
          ),
        );
      }
    }
    if (wyePicks.length) {
      wyeFound = true;
      // Меню структур: 12/18/24 стрелки × «крона/цепочка». Каждая
      // следующая генерация сдвигает выбор по кругу, а не берёт максимум.
      const groups = new Map<string, GeneralPick[]>();
      for (const pick of wyePicks) {
        const key = `${pick.wyeWyes}:${pick.wyeMode}`;
        const list = groups.get(key) ?? [];
        list.push(pick);
        groups.set(key, list);
      }
      const keys = [...groups.keys()].sort((a, b) => {
        const [aN, aM] = a.split(':');
        const [bN, bM] = b.split(':');
        if (aM !== bM) return aM === 'bush' ? -1 : 1;
        return Number(aN) - Number(bN);
      });
      const offset = Math.abs(baseSeed) % keys.length;
      let chosen: GeneralPick | null = null;
      for (let step = 0; step < keys.length; step++) {
        const key = keys[(offset + step) % keys.length];
        const list = groups.get(key)!;
        const fresh = list.filter((p) => !avoid.has(p.fingerprint));
        const pool = (fresh.length ? fresh : list)
          .slice()
          .sort((a, b) => scoreOf(a) - scoreOf(b));
        chosen = pool[0];
        if (!avoid.has(chosen.fingerprint)) break;
      }
      if (chosen) {
        best = chosen;
        bestScore = scoreOf(chosen);
      }
    }
  }

  let graphFound = false;
  const runGraph = (count: number) => {
    for (let i = 0; i < count; i++) {
      if (Date.now() > deadline) break;
      tries++;
      const solutions = solveGraphRewrite(
        inv,
        (options.seed ?? baseSeed) + i * 7919,
        1200,
      );
      for (const solution of solutions) {
        remember({
          pieces: solution.pieces,
          joints: solution.joints,
          counts: solution.counts,
          total: solution.total,
          check: solution.check,
          fingerprint: solution.fingerprint,
          nameKey: 'switchWeb',
          startEntry: 'a',
          solverKind: 'graph',
          matching: false,
        });
      }
      if (solutions.length) {
        graphFound = true;
        break;
      }
    }
  };

  if (!wyeFound && inv.switch >= 4) {
    runGraph(4);
  }

  // Если wye-движок или graph-rewrite уже собрал сеть, matching не нужен.
  const seeds = [7, 8, 3, 6, 1, 2, 10, 15];
  if (!wyeFound && !graphFound) {
  for (let i = 0; i < seeds.length; i++) {
    if (Date.now() > deadline) break;
    tries++;
    const budget = Math.min(
      2500,
      Math.max(700, deadline - Date.now()),
    );
    const matchSeed = seeds[(i + baseSeed) % seeds.length];
    const solution = solveMatching(
      inv,
      matchSeed,
      budget,
      false,
      undefined,
      10,
    );
    if (!solution) continue;
    const check = checkLayout(solution.pieces, solution.joints, {
      piece: 0,
      entry: solution.startEntry,
    });
    if (!check.ok) continue;
    const fingerprint = layoutFingerprint(solution.pieces);
    remember({
      pieces: solution.pieces,
      joints: solution.joints,
      counts: solution.counts,
      total: solution.total,
      check,
      fingerprint,
      nameKey:
        solution.counts.crossing > 0
          ? nameKeyForLayout(
              solution.pieces,
              layoutBBox(solution.pieces),
              1,
            )
          : 'switchWeb',
      startEntry: solution.startEntry,
      solverKind: 'port',
      matching: true,
    });
  }

  }

  // Гарантированный запас: две стрелки встык замыкаются почти всегда.
  if (!best) {
    const fallback = solveMatching(
      { ...inv, switch: 2 },
      1,
      1500,
      false,
    );
    if (fallback) {
      const check = checkLayout(fallback.pieces, fallback.joints, {
        piece: 0,
        entry: fallback.startEntry,
      });
      if (check.ok) {
        remember({
          pieces: fallback.pieces,
          joints: fallback.joints,
          counts: fallback.counts,
          total: fallback.total,
          check,
          fingerprint: layoutFingerprint(fallback.pieces),
          nameKey: 'switchWeb',
          startEntry: fallback.startEntry,
          solverKind: 'port',
          matching: true,
        });
      }
    }
  }

  const chosen = best as GeneralPick | null;
  if (!chosen) {
    // Последний запас: обычная замкнутая петля из библиотеки.
    return generateLayout({
      ...options,
      generalOnly: false,
      inventory: { ...inv, crossing: 0, bridge: 0 },
    });
  }

  const bbox = layoutBBox(chosen.pieces);
  const layout: LayoutModel = {
    pieces: chosen.pieces,
    joints: chosen.joints,
    counts: chosen.counts,
    total: chosen.total,
    bbox,
    fingerprint: chosen.fingerprint,
    name: layoutName(lang, chosen.nameKey, ''),
    nameKey: chosen.nameKey,
    overpasses: countBridgeOverpasses(chosen.pieces, chosen.joints),
    source: 'solver',
    solverKind: chosen.solverKind,
    matching: chosen.matching,
    lapsToCover: chosen.check.lapsToCover,
    startEntry: chosen.startEntry,
  };
  return {
    ok: true,
    layout,
    check: chosen.check,
    target,
    tries,
    usedSwitches: chosen.counts.switch > 0,
    repeated: options.seen?.has(chosen.fingerprint) ?? false,
    repeatKind: options.seen?.has(chosen.fingerprint)
      ? 'history'
      : undefined,
    note:
      chosen.solverKind === 'random'
        ? t(lang, 'gen.note.random')
        : chosen.solverKind === 'wye'
          ? t(lang, 'gen.note.wye')
          : chosen.solverKind === 'graph'
            ? t(lang, 'gen.note.graph')
            : t(lang, 'gen.note.generalOnly'),
  };
}

/**
 * Главная функция: случайно-направленный поиск замкнутого трека,
 * подходящего под количество деталей и инвентарь.
 */
export function generateLayout(options: GenerateOptions): GenerateResult {
  if (options.generalOnly) return generateGeneralOnly(options);
  const inv = options.inventory;
  const lang = options.lang ?? 'ru';
  const target = Math.max(
    0,
    Math.round(
      clamp(options.fraction, 0, 1) * inventoryTotal(inv),
    ),
  );

  if (inv.curve < 12) {
    const missing = 12 - inv.curve;
    return {
      ok: false,
      reason: t(lang, 'gen.error.curves.title'),
      advice: t(lang, 'gen.error.curves.advice', { n: missing }),
      missingCurves: missing,
    };
  }

  if (options.forceBridge) {
    const bridge = solveV2BridgeLayout(inv);
    if (bridge) {
      const bbox = layoutBBox(bridge.pieces);
      return {
        ok: true,
        layout: {
          pieces: bridge.pieces,
          joints: bridge.joints,
          counts: bridge.counts,
          total: bridge.total,
          bbox,
          fingerprint: bridge.fingerprint,
          name: layoutName(lang, 'bridge', ''),
          nameKey: 'bridge',
          overpasses: 0,
          source: 'solver',
          solverKind: 'v2',
          matching: false,
          lapsToCover: bridge.check.lapsToCover,
          startEntry: 'stem',
        },
        check: bridge.check,
        target,
        tries: 1,
        usedSwitches: true,
        repeated: false,
        note: t(lang, 'gen.note.bridge3d'),
      };
    }
  }

  // Быстрый путь для наборов без стрелок: берём готовую замкнутую петлю
  // из предрасчитанной библиотеки. В браузере не выполняется поиск.
  if (
    inv.switch === 0 &&
    inv.crossing === 0 &&
    inv.bridge === 0 &&
    target <= 20
  ) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const loop = pickLoopNearTarget(
        inv,
        target,
        (options.seed ?? Date.now()) + attempt * 7919,
      );
      if (!loop) break;
      try {
        const built = new LayoutBuilder().buildLoop(
          loopItems(loop.seq),
          [],
          { slop: 8 },
        );
        const check = checkLayout(built.pieces, built.joints, {
          piece: 0,
          entry: 'a',
        });
        if (!check.ok || hasCollisions(built.pieces, built.joints)) continue;
        const counts = countPieces(built.pieces);
        const total = totalOf(counts);
        if (
          counts.curve > inv.curve ||
          counts.straight > inv.straight ||
          counts.level > inv.level
        ) {
          continue;
        }
        const bbox = layoutBBox(built.pieces);
        const fingerprint = layoutFingerprint(built.pieces);
        const nameKey = nameKeyForLayout(
          built.pieces,
          bbox,
          check.lapsToCover,
        );
        options.onProgress?.({
          seq: 1,
          batch: 1,
          attempt: 1,
          phase: 'stage',
          family: 'library',
          pieces: [],
          joints: [],
          openPorts: [],
          counts: countPieces([]),
          total: 0,
        });
        options.onProgress?.({
          seq: 2,
          batch: 1,
          attempt: 1,
          phase: 'candidate',
          family: 'library',
          pieces: built.pieces,
          joints: built.joints,
          openPorts: [],
          counts,
          total,
        });
        const seenBefore = options.seen?.has(fingerprint) ?? false;
        const seenSimple =
          options.seenSimpleOval === true &&
          counts.switch === 0 &&
          counts.curve === 12 &&
          counts.straight === 2;
        const repeated = seenBefore || seenSimple;
        const repeatKind = seenSimple
          ? ('simple-oval' as const)
          : seenBefore
            ? ('history' as const)
            : undefined;
        const layout: LayoutModel = {
          pieces: built.pieces,
          joints: built.joints,
          counts,
          total,
          bbox,
          fingerprint,
          name: layoutName(lang, nameKey, ''),
          nameKey,
          overpasses: 0,
          source: 'solver',
          solverKind: 'library',
          matching: false,
          lapsToCover: check.lapsToCover,
          startEntry: 'a',
        };
        return {
          ok: true,
          layout,
          check,
          target,
          tries: 1,
          usedSwitches: false,
          repeated,
          repeatKind,
          note: t(lang, 'gen.note.library'),
        };
      } catch {
        // Битая запись библиотеки — пробуем следующую.
      }
    }
  }

  // Для больших наборов новый точный движок v2 становится основным
  // и в обычном режиме; шаблоны остаются fallback'ом.
  if (inventoryTotal(inv) >= 150 && inv.switch >= 12) {
    const seed = options.seed ?? (Date.now() & 0x7fffffff);
    const dfsSolutions = solveNetworkDfs(inv, {
      maxPieces: 100,
      maxNodes: 50000,
      maxResults: 4,
      timeMs: Math.min(2200, options.matchingTimeBudgetMs ?? 2200),
      seed,
      reverseJunctions: options.reverseJunctions,
      reverseNodes: 1500,
      reverseTimeMs: 15,
    });
    const solutions: V2Like[] = dfsSolutions.slice();
    if (
      !solutions.length ||
      Math.max(...solutions.map((x) => x.counts.switch)) < 12
    ) {
      const extra = solveV2Many(
        inv,
        seed,
        Math.min(2600, options.matchingTimeBudgetMs ?? 2600),
      );
      const have = new Set(solutions.map((x) => x.fingerprint));
      for (const solution of extra) {
        if (have.has(solution.fingerprint)) continue;
        have.add(solution.fingerprint);
        solutions.push(solution);
      }
    }
    if (options.forceCrossing && inv.crossing >= 1 && inv.curve >= 24 && inv.straight >= 2) {
      const crossings = solveCrossingNetworks(inv, {
        maxResults: 4,
        maxDepth: 16,
        maxGap: 5,
        timeMs: Math.min(1800, options.matchingTimeBudgetMs ?? 1800),
        seed,
      });
      for (const crossing of crossings) {
        if (solutions.some((x) => x.fingerprint === crossing.fingerprint)) {
          continue;
        }
        solutions.push({
          pieces: crossing.pieces,
          joints: crossing.joints,
          counts: crossing.counts,
          total: crossing.total,
          fingerprint: crossing.fingerprint,
          check: crossing.check,
          flexMm: crossing.forcedMm,
          startEntry: 'a',
        });
      }
    }
    if (inv.bridge >= 1 && inv.switch >= 6 && inv.curve >= 20) {
      const bridge = solveV2BridgeLayout(inv);
      if (
        bridge &&
        !solutions.some((x) => x.fingerprint === bridge.fingerprint)
      ) {
        solutions.push({
          pieces: bridge.pieces,
          joints: bridge.joints,
          counts: bridge.counts,
          total: bridge.total,
          fingerprint: bridge.fingerprint,
          check: bridge.check,
          startEntry: 'stem',
          nameKey: 'bridge',
          overpasses: 0,
        });
      }
    }
    if (options.forceCrossing) {
      const crossing = solutions.find((x) => x.counts.crossing > 0);
      if (crossing) {
        const bbox = layoutBBox(crossing.pieces);
        return {
          ok: true,
          layout: {
            pieces: crossing.pieces,
            joints: crossing.joints,
            counts: crossing.counts,
            total: crossing.total,
            bbox,
            fingerprint: crossing.fingerprint,
            name: layoutName(lang, 'switchWeb', ''),
            nameKey: 'switchWeb',
            overpasses: 0,
            source: 'solver',
            solverKind: 'v2',
            matching: false,
            lapsToCover: crossing.check.lapsToCover,
            startEntry: 'a',
            ...(crossing.flexMm ? { flexMm: crossing.flexMm } : {}),
          },
          check: crossing.check,
          target,
          tries: solutions.length,
          usedSwitches: false,
          repeated: options.seen?.has(crossing.fingerprint) ?? false,
          repeatKind: options.seen?.has(crossing.fingerprint)
            ? 'history'
            : undefined,
          note: t(lang, 'gen.note.crossing', {
            mm: (crossing.flexMm ?? 0).toFixed(1),
          }),
        };
      }
    }
    if (options.forceBridge) {
      const bridge = solutions.find((x) => x.counts.bridge > 0);
      if (bridge) {
        const bbox = layoutBBox(bridge.pieces);
        return {
          ok: true,
          layout: {
            pieces: bridge.pieces,
            joints: bridge.joints,
            counts: bridge.counts,
            total: bridge.total,
            bbox,
            fingerprint: bridge.fingerprint,
            name: layoutName(lang, bridge.nameKey ?? 'bridge', ''),
            nameKey: bridge.nameKey ?? 'bridge',
            overpasses: bridge.overpasses ?? 0,
            source: 'solver',
            solverKind: 'v2',
            matching: false,
            lapsToCover: bridge.check.lapsToCover,
            startEntry: bridge.startEntry ?? 'stem',
          },
          check: bridge.check,
          target,
          tries: solutions.length,
          usedSwitches: bridge.counts.switch > 0,
          repeated: options.seen?.has(bridge.fingerprint) ?? false,
          repeatKind: options.seen?.has(bridge.fingerprint)
            ? 'history'
            : undefined,
          note: t(lang, 'gen.note.bridge3d'),
        };
      }
    }
    if (solutions.length) {
      const chosen = solutions.reduce((a, b) =>
        b.total > a.total ? b : a,
      );
      const bbox = layoutBBox(chosen.pieces);
      const layout: LayoutModel = {
        pieces: chosen.pieces,
        joints: chosen.joints,
        counts: chosen.counts,
        total: chosen.total,
        bbox,
        fingerprint: chosen.fingerprint,
        name: layoutName(lang, chosen.nameKey ?? 'switchWeb', ''),
        nameKey: chosen.nameKey ?? 'switchWeb',
        overpasses: chosen.overpasses ?? 0,
        source: 'solver',
        solverKind: 'v2',
        matching: false,
        lapsToCover: chosen.check.lapsToCover,
        startEntry: chosen.startEntry ?? 'stem',
        ...(chosen.flexMm ? { flexMm: chosen.flexMm } : {}),
      };
      return {
        ok: true,
        layout,
        check: chosen.check,
        target,
        tries: solutions.length,
        usedSwitches: chosen.counts.switch > 0,
        repeated: options.seen?.has(chosen.fingerprint) ?? false,
        repeatKind: options.seen?.has(chosen.fingerprint)
          ? 'history'
          : undefined,
        note:
          chosen.flexMm !== undefined
            ? t(lang, 'gen.note.crossing', { mm: chosen.flexMm.toFixed(1) })
            : t(lang, 'gen.note.v2'),
      };
    }
  }

  const rng = mulberry32(
    options.seed ?? (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)),
  );
  const attempts =
    options.attempts ??
    (inventoryTotal(inv) >= 120
      ? 350
      : inventoryTotal(inv) >= 80
        ? 500
        : 900);
  const avoid = options.avoid ?? new Set<string>();
  const maxPairs = Math.min(16, Math.floor((inv.curve - 12) / 4));
  // Каждый разъезд добавляет 4 кривые к базовым 12, поэтому число разъездов
  // ограничено и запасом кривых: 12 + 4·(пары + разъезды).
  const maxLenses = Math.min(
    12,
    Math.floor(inv.switch / 2),
    maxPairs,
  );
  // Половина дублируется. Разъезд и мост заменяют прямые участки, поэтому
  // их прямые не занимают половину целиком: добавляем их к бюджету.
  const maxHalfStraights = Math.min(
    60,
    Math.floor(
      (inv.straight +
        inv.level +
        4 * maxLenses +
        8 * Math.min(2, inv.bridge)) /
        2,
    ),
  );

  const switchTarget =
    2 *
    Math.min(
      12,
      Math.floor(inv.switch / 2),
      Math.floor((inv.curve - 12) / 4),
    );
  const candidates: Candidate[] = [];
  let tries = 0;
  let progressSeq = 0;
  let progressBatch = 0;
  let lastReport = 0;
  let lastFamily: SearchFamily | null = null;
  let lastPhase: SearchPhase | null = null;
  // Кандидаты не мелькают по 15 раз в секунду: показываем только те, что
  // улучшают уже показанный лучший результат, и не чаще ~3 раз в секунду.
  let reportedBestScore = Infinity;
  let reportedFingerprint = '';
  // После успешного замыкания сети не мигаем другими кандидатами:
  // показываем готовую сеть, пока генератор выбирает финальный вариант.
  let completed = false;
  let matchingSolved = false;

  // Реальный прогресс: снимки уже собранных деталей. Смена семейства/фазы
  // проходит сразу, одинаковые кадры — с троттлингом.
  const report = (
    frame: Omit<SearchProgress, 'seq'>,
    force = false,
  ) => {
    if (!options.onProgress || completed) return;
    const now = Date.now();
    const changed =
      frame.family !== lastFamily || frame.phase !== lastPhase;
    const minGap = frame.phase === 'candidate' ? 320 : 40;
    if (!force && !changed && now - lastReport < minGap) return;
    lastReport = now;
    lastFamily = frame.family;
    lastPhase = frame.phase;
    if (frame.phase === 'check') completed = true;
    options.onProgress({
      ...frame,
      seq: ++progressSeq,
      pieces: frame.pieces.slice(),
      joints: frame.joints.slice(),
    });
  };

  /** Крупная стадия без новой геометрии: UI меняет подпись, кадр не мелькает. */
  const stage = (family: SearchFamily) => {
    report(
      {
        batch: ++progressBatch,
        attempt: tries,
        phase: 'stage',
        family,
        pieces: [],
        joints: [],
        openPorts: [],
        counts: countPieces([]),
        total: 0,
      },
      true,
    );
  };

  const consider = (candidate: Candidate) => {
    candidates.push(candidate);
    const solver = candidate.solver === true;
    const better = candidate.score < reportedBestScore;
    if (!solver && !better) return;
    if (!solver && candidate.fingerprint === reportedFingerprint) return;
    if (!solver && Date.now() - lastReport < 320) return;
    reportedBestScore = Math.min(reportedBestScore, candidate.score);
    reportedFingerprint = candidate.fingerprint;
    report(
      {
        batch: ++progressBatch,
        attempt: tries,
        phase: 'candidate',
        family: candidate.solverKind ?? 'template',
        pieces: candidate.build.pieces,
        joints: candidate.build.joints,
        openPorts: [],
        counts: candidate.counts,
        total: candidate.total,
      },
      solver,
    );
  };

  for (let attempt = 0; attempt < attempts; attempt++) {
    tries++;
    // Кривые: 12 + 4p. Тянемся к цели, но иногда пробуем соседние варианты.
    // Часть попыток — «много стрелок»: пары кривых почти не тратятся,
    // а весь бюджет уходит на разъезды.
    const switchHeavy = maxLenses >= 1 && rng() < 0.5;
    let pairs = 0;
    if (switchHeavy) {
      pairs = rng() < 0.2 ? Math.min(1, maxPairs) : 0;
    } else if (maxPairs > 0) {
      let wanted = clamp(Math.round((target - 12) / 8), 0, maxPairs);
      // Если есть стрелки, иногда оставляем кривые для разъездов.
      if (maxLenses > 0 && rng() < 0.45) {
        wanted = randInt(rng, 0, Math.min(1, maxPairs));
      }
      pairs = clamp(wanted + randInt(rng, -1, 1), 0, maxPairs);
    }
    // Если есть стрелки, оставляем место хотя бы для одного разъезда.
    if (maxLenses > 0 && pairs >= maxPairs) {
      pairs = Math.max(0, maxPairs - 1);
    }
    const baseCurves = 12 + 4 * pairs;
    // Пары и разъезды делят один бюджет кривых: pairs + lenses ≤ maxPairs.
    const lensesBudget = Math.max(0, Math.min(maxLenses, maxPairs - pairs));

    // Мост занимает 8 прямых, но сам состоит из 4 деталей: чтобы попасть
    // в цель по количеству, планируем на 4 прямых больше. В режиме
    // «много стрелок» мосты не ставим: они отнимают прямые у разъездов.
    const bridgeGuess =
      !switchHeavy &&
      inv.bridge > 0 &&
      inv.straight + inv.level >= 8 &&
      rng() < 0.7
        ? 1
        : 0;
    const switchGuess =
      lensesBudget > 0
        ? switchHeavy
          ? 2 * lensesBudget
          : rng() < 0.7
            ? 2 * randInt(rng, 1, lensesBudget)
            : 0
        : 0;
    const wantedHalf =
      (target - baseCurves - switchGuess) / 2 + bridgeGuess * 2;
    let halfStraights = clamp(
      Math.round(wantedHalf) + randInt(rng, -2, 2),
      0,
      maxHalfStraights,
    );
    if (switchHeavy) {
      // Нужно достаточно длинных прямых участков под каждый разъезд.
      const needed = Math.min(
        maxHalfStraights,
        4 * Math.ceil(lensesBudget / 2) + 4,
      );
      halfStraights = randInt(rng, needed, maxHalfStraights);
    } else if (rng() < 0.12) {
      halfStraights = randInt(rng, 0, maxHalfStraights);
    }

    const half = makeHalf(
      rng,
      pairs,
      halfStraights,
      switchHeavy ? 9 : randInt(rng, 1, 4),
      switchHeavy,
    );
    let items = [...half, ...half];

    if (!switchHeavy && inv.bridge > 0 && rng() < 0.8) {
      const wantedBridges =
        inv.bridge > 1 && rng() < 0.2 ? 2 : 1;
      items = insertBridges(
        items,
        Math.min(wantedBridges, inv.bridge),
        rng,
      ).items;
    }

    // Разъезды на длинных прямых участках.
    const lenses: LensSpec[] = [];
    if (
      lensesBudget > 0 &&
      halfStraights >= 1 &&
      (switchHeavy || rng() < 0.72)
    ) {
      const runs = straightRuns(items);
      const usable = runs.filter((r) => r.length >= 4 && r.start > 0);
      if (usable.length) {
        const wanted = Math.min(
          lensesBudget,
          switchHeavy
            ? lensesBudget
            : rng() < 0.55
              ? lensesBudget
              : randInt(rng, 1, lensesBudget),
        );
        if (switchHeavy) {
          // На длинном участке можно поставить несколько разъездов
          // подряд — получается стрелочная «лестница».
          const perRun = usable.map((r) => Math.floor(r.length / 4));
          let placed = 0;
          let progress = true;
          while (placed < wanted && progress) {
            progress = false;
            for (let ri = 0; ri < usable.length && placed < wanted; ri++) {
              const run = usable[ri];
              const used = lenses.filter(
                (l) =>
                  l.index >= run.start &&
                  l.index < run.start + run.length,
              ).length;
              if (used >= perRun[ri]) continue;
              lenses.push({
                index: run.start + used * 4,
                count: 4,
              });
              placed++;
              progress = true;
            }
          }
        } else {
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
        }
        lenses.sort((a, b) => a.index - b.index);
      }
    }

    let built: BuildResult;
    try {
      // Переезды геометрически равны прямой, но два переезда встык
      // физически не соединяются — чередуем их с обычными прямыми.
      let levelsLeft = inv.level;
      let previousLevel = false;
      built = new LayoutBuilder(() => {
        if (levelsLeft > 0 && !previousLevel) {
          levelsLeft--;
          previousLevel = true;
          return 'level';
        }
        previousLevel = false;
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
    const overpasses = countBridgeOverpasses(built.pieces, built.joints);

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
    // Пользователь принёс стрелки — используем их по возможности больше.
    score -= counts.switch * 8;
    if (counts.bridge > 0) score -= 3;
    else if (inv.bridge > 0) score += 1;
    // Мост над другим путём — то, ради чего мост и добавляли.
    score -= overpasses * 6;
    if (options.preferOverpass) {
      score += overpasses > 0 ? -1000 : 1000;
    }
    if (options.preferChords) {
      score += lenses.length > 0 ? -1000 : 1000;
    }
    score += Math.max(0, aspect - 2.6) * 6;
    if (Math.min(w, h) < 480) score += (480 - Math.min(w, h)) * 0.02;
    // Немного поощряем использование переездов, если они есть.
    if (counts.level > 0 && inv.level > 0) score -= 0.2;
    // Свежесть: мягко предпочитаем новую форму, но не в ущерб количеству.
    if (avoid.has(fp)) score += 30;
    score += rng() * 0.9;

    consider({
      build: built,
      counts,
      total,
      fingerprint: fp,
      nameKey:
        overpasses > 0
          ? 'overpass'
          : nameKeyForLayout(built.pieces, bbox, 1),
      score,
      lenses: lenses.length,
      overpasses,
      startEntry: 'a',
    });
  }

  // «Тета»: два круга на общем прямом участке между двумя стрелками.
  // Это настоящее ветвление: стрелки не объезжают путь, а направляют
  // поезд в разные круги, при этом общий участок используется в обе стороны.
  if (
    inv.switch >= 2 &&
    inv.curve >= 20 &&
    inv.crossing === 0 &&
    inv.bridge <= 1 &&
    (inv.bridge === 0 ? inv.straight >= 1 : inv.straight >= 8)
  ) {
    tries++;
    const variants = solveTheta(inv, 1500);
    for (const solution of variants) {
      const fp = solution.fingerprint;
      let score = Math.abs(solution.total - target) * 6;
      if (solution.total < target) {
        score += (target - solution.total) * 1.5;
      }
      // Заметный бонус за ветвление: иначе тета проигрывает разъездам.
      score -= 45;
      score -= solution.counts.switch * 8;
      // Тета с мостом/переездом использует редкие детали — даём ей шанс
      // выиграть у rewrite-многоугольника.
      if (solution.counts.bridge > 0) score -= 80;
      if (solution.counts.level > 0) score -= 8;
      if (avoid.has(fp)) score += 30;
      score += rng() * 1.5;
      consider({
        build: {
          pieces: solution.pieces,
          joints: solution.joints,
          startPort: { piece: 0, port: 'stem' },
          items: [],
          lenses: [],
        },
        counts: solution.counts,
        total: solution.total,
        fingerprint: fp,
        nameKey: 'theta',
        score,
        lenses: 0,
        overpasses: 0,
        startEntry: 'stem',
        solver: true,
        solverKind: 'theta',
      });
    }
  }

  stage('template');

  // Мост через другой путь: две боковые петли, нижняя прямая и мост по центру.
  // Базовая форма — 18 кривых + 8 прямых + мост (30 деталей); каждая
  // дополнительная пара прямых на боковых петлях добавляет 4 детали.
  // Мост можно разделить на две половины и вставить между ними N прямых
  // на опорах: тогда нижняя ветка проходит под серединой настила.
  if (inv.curve >= 18 && inv.straight + inv.level >= 8 && inv.bridge >= 1) {
    const maxA = Math.min(4, Math.floor((inv.straight + inv.level - 8) / 4));
    for (let a = 0; a <= maxA; a++) {
      const baseStraights = 8 + 4 * a;
      const maxN = Math.min(
        16,
        Math.floor(inv.straight + inv.level - baseStraights),
      );
      for (let n = 0; n <= maxN; n++) {
        for (const shift of [-1, 0, 1]) {
        tries++;
        try {
          const leftBottom = 2 + a + Math.ceil(n / 2) + shift;
          const rightBottom = 2 + a + Math.floor(n / 2) - shift;
          const items: SeqItem[] = [{ kind: 'bridge', span: n }];
          for (let i = 0; i < a; i++) items.push({ kind: 'straight' });
          for (let i = 0; i < 6; i++) items.push({ kind: 'curve', turn: 1 });
          for (let i = 0; i < leftBottom; i++) items.push({ kind: 'straight' });
          for (let i = 0; i < 3; i++) items.push({ kind: 'curve', turn: 1 });
          for (let i = 0; i < 4; i++) items.push({ kind: 'straight' });
          for (let i = 0; i < 3; i++) items.push({ kind: 'curve', turn: -1 });
          for (let i = 0; i < rightBottom; i++) items.push({ kind: 'straight' });
          for (let i = 0; i < 6; i++) items.push({ kind: 'curve', turn: -1 });
          for (let i = 0; i < a; i++) items.push({ kind: 'straight' });

          const built = new LayoutBuilder().buildLoop(items, []);
          const counts = countPieces(built.pieces);
          if (exceedsInventory(counts, inv)) continue;
          if (hasLevelConflict(built.pieces, built.joints)) continue;
          if (hasCollisions(built.pieces, built.joints)) continue;
          const overpasses = countBridgeOverpasses(
            built.pieces,
            built.joints,
          );
          if (overpasses === 0) continue;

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
          score -= 3;
          score -= overpasses * 6;
          if (n > 0) score -= 2;
          score += Math.max(0, aspect - 2.6) * 6;
          if (avoid.has(fp)) score += 30;
          score += rng() * 0.5;
          consider({
            build: built,
            counts,
            total,
            fingerprint: fp,
            nameKey: n > 0 ? 'splitOverpass' : 'overpass',
            score,
            lenses: 0,
            overpasses,
            startEntry: 'a',
            bridgeSpan: n,
          });
        } catch {
          // Шаблон не подошёл — пробуем следующий размер.
        }
        }
      }
    }
  }

  // Восьмёрка через пересечение 6376: 24 кривые, 2 прямые, 1 пересечение.
  // Измеренная геометрия даёт ~9,2 мм натяга на двух стыках.
  if (inv.crossing >= 1 && inv.curve >= 24 && inv.straight + inv.level >= 2) {
    tries++;
    try {
      const built = new LayoutBuilder().buildFigureEight();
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
          const bbox = layoutBBox(built.pieces);
          const w = bbox.maxX - bbox.minX;
          const h = bbox.maxY - bbox.minY;
          const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h));
          let score = Math.abs(total - target) * 6;
          if (total < target) score += (target - total) * 1.5;
          score -= 4;
          score += Math.max(0, aspect - 2.6) * 6;
          if (avoid.has(fp)) score += 30;
          score += rng() * 0.6;
          consider({
            build: built,
            counts,
            total,
            fingerprint: fp,
            nameKey: 'figureEight',
            score,
            lenses: 0,
            overpasses: 0,
            startEntry: 'a',
            flexMm: 9.2,
          });
        }
      }
    } catch {
      // Восьмёрка не помещается — пропускаем.
    }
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
          if (avoid.has(fp)) score += 30;
          score += 2.5;
          consider({
            build: built,
            counts,
            total,
            fingerprint: fp,
            nameKey: 'doubleLoop',
            score,
            lenses: 0,
            overpasses: 0,
            startEntry: 'stem',
          });
        }
      }
    } catch {
      // Игнорируем: семейство может не подойти.
    }
  }

  // Макро-формы: правильные многоугольники со скруглёнными углами.
  // 12 кривых делятся на N сторон по k кривых (N·k = 12). Прямые стороны
  // дают треугольник, квадрат, шестиугольник и 12-гранник — визуально
  // гораздо разнообразнее симметричного овала.
  const macroShapes: { k: number; key: LayoutNameKey }[] = [
    { k: 1, key: 'dodecagon' },
    { k: 2, key: 'hexLoop' },
    { k: 3, key: 'squareLoop' },
    { k: 4, key: 'triangleLoop' },
    { k: 6, key: 'stadium' },
  ];
  for (const shape of macroShapes) {
    const sides = 12 / shape.k;
    const slotBudget = inv.straight + inv.level;
    const maxRun = Math.floor(slotBudget / sides);
    if (maxRun < 0) continue;
    const targetRun = Math.max(
      0,
      Math.floor((target - 12) / sides),
    );
    const runsToTry = [
      ...new Set([
        maxRun,
        Math.max(0, maxRun - 4),
        Math.min(maxRun, targetRun),
      ]),
    ];
    for (const run of runsToTry) {
      if (run < 0 || run * sides > slotBudget) continue;
      tries++;
      const items: SeqItem[] = [];
      for (let side = 0; side < sides; side++) {
        for (let c = 0; c < shape.k; c++) {
          items.push({ kind: 'curve', turn: 1 });
        }
        for (let st = 0; st < run; st++) items.push({ kind: 'straight' });
      }
      // Разъезды распределяем по сторонам, по 4 прямые на каждый.
      const allRuns = straightRuns(items).filter((r) => r.length >= 4);
      const lenses: LensSpec[] = [];
      if (allRuns.length && maxLenses > 0) {
        const perRun = allRuns.map((r) => Math.floor(r.length / 4));
        let placed = 0;
        let progress = true;
        while (placed < maxLenses && progress) {
          progress = false;
          for (let ri = 0; ri < allRuns.length && placed < maxLenses; ri++) {
            if (perRun[ri] <= 0) continue;
            const used = lenses.filter(
              (l) =>
                l.index >= allRuns[ri].start &&
                l.index < allRuns[ri].start + allRuns[ri].length,
            ).length;
            if (used >= perRun[ri]) continue;
            lenses.push({
              index: allRuns[ri].start + used * 4,
              count: 4,
            });
            placed++;
            progress = true;
          }
        }
        lenses.sort((a, b) => a.index - b.index);
      }
      let built: BuildResult;
      try {
        let levelsLeft = inv.level;
        let previousLevel = false;
        built = new LayoutBuilder(() => {
          if (levelsLeft > 0 && !previousLevel) {
            levelsLeft--;
            previousLevel = true;
            return 'level';
          }
          previousLevel = false;
          return 'straight';
        }).buildLoop(items, lenses);
      } catch {
        continue;
      }
      const counts = countPieces(built.pieces);
      if (exceedsInventory(counts, inv)) continue;
      if (hasLevelConflict(built.pieces, built.joints)) continue;
      if (hasCollisions(built.pieces, built.joints)) continue;
      const total = totalOf(counts);
      const rawBox = layoutBBox(built.pieces);
      if (rawBox.maxY - rawBox.minY > rawBox.maxX - rawBox.minX) {
        rotatePieces(built.pieces, built.joints, 90);
      }
      const fp = layoutFingerprint(built.pieces);
      const bbox = layoutBBox(built.pieces);
      const w = bbox.maxX - bbox.minX;
      const h = bbox.maxY - bbox.minY;
      const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h));
      let score = Math.abs(total - target) * 6;
      if (total < target) score += (target - total) * 1.5;
      score -= counts.switch * 20;
      score += Math.max(0, aspect - 2.6) * 6;
      if (avoid.has(fp)) score += 30;
      score += rng() * 0.6;
      consider({
        build: built,
        counts,
        total,
        fingerprint: fp,
        nameKey: shape.key,
        score,
        lenses: lenses.length,
        overpasses: 0,
        startEntry: 'a',
      });
    }
  }

  // Общий open-port matching: A* пути между всеми открытыми портами.
  if (
    inv.switch >= 2 &&
    (inv.crossing >= 1 ||
      (inv.straight >= 1 && inv.bridge === 0 && inv.level === 0)) &&
    (options.usePortSolver ?? options.variety !== false)
  ) {
    tries++;
    const matchingBatch = ++progressBatch;
    const matched = solveMatching(
      inv,
      options.seed ?? 1,
      options.matchingTimeBudgetMs ??
        (inv.crossing >= 1 ? 5000 : 1800),
      false,
      (step) => {
        report({
          batch: matchingBatch,
          attempt: step.attempt,
          phase: step.phase,
          family: 'matching',
          pieces: step.pieces,
          joints: step.joints,
          openPorts: step.openPorts,
          counts: step.counts,
          total: step.total,
          used: step.used,
        });
      },
    );
    if (matched) {
      matchingSolved = true;
      const fp = layoutFingerprint(matched.pieces);
      let score = Math.abs(matched.total - target) * 6;
      if (matched.total < target) {
        score += (target - matched.total) * 1.5;
      }
      score -= matched.counts.switch * 20;
      score -= 25;
      if (avoid.has(fp)) score += 30;
      consider({
        build: {
          pieces: matched.pieces,
          joints: matched.joints,
          startPort: { piece: 0, port: 'a' },
          items: [],
          lenses: [],
        },
        counts: matched.counts,
        total: matched.total,
        fingerprint: fp,
        nameKey:
          matched.counts.crossing > 0
            ? nameKeyForLayout(
                matched.pieces,
                layoutBBox(matched.pieces),
                1,
              )
            : 'switchWeb',
        score,
        lenses: Math.floor(matched.counts.switch / 2),
        overpasses: countBridgeOverpasses(
          matched.pieces,
          matched.joints,
        ),
        startEntry: matched.startEntry,
        flexMm: matched.counts.crossing > 0 ? 9.2 : undefined,
        solver: true,
        solverKind: 'port',
        matching: true,
      });
    }
  }

  // Порт-графовый солвер: собирает узлы (стрелки/пересечения) и замыкает
  // открытые порты дугами. Сейчас это dogbone и восьмёрка через 6376.
  const usePortSolver =
    options.usePortSolver ??
    (options.variety !== false &&
      (inv.switch >= 2 || inv.crossing >= 1));
  if (usePortSolver && !matchingSolved) {
    tries++;
    stage('port');
    const solution = solvePortGraph({
      inventory: inv,
      seed: options.seed ?? 1,
      timeBudgetMs: 5000,
    });
    if (solution) {
      const fp = solution.fingerprint;
      const startEntry = solution.counts.crossing > 0 ? 'a' : 'stem';
      const bbox = layoutBBox(solution.pieces);
      let score = Math.abs(solution.total - target) * 6;
      if (solution.total < target) {
        score += (target - solution.total) * 1.5;
      }
      score -= solution.counts.switch * 20;
      score -= 20;
      if (avoid.has(fp)) score += 30;
      consider({
        build: {
          pieces: solution.pieces,
          joints: solution.joints,
          startPort: { piece: 0, port: startEntry },
          items: [],
          lenses: [],
        },
        counts: solution.counts,
        total: solution.total,
        fingerprint: fp,
        nameKey: nameKeyForLayout(solution.pieces, bbox, 1),
        score,
        lenses: Math.floor(solution.counts.switch / 2),
        overpasses: countBridgeOverpasses(
          solution.pieces,
          solution.joints,
        ),
        startEntry,
        flexMm:
          solution.counts.crossing > 0 ? 9.2 : undefined,
        solver: true,
        solverKind: 'port',
      });
    }
  }

  // Rewrite-солвер: независимо строит многоугольник, случайно раздвигает
  // стороны, ставит цепочки разъездов и мосты, затем проверяет сеть.
  const useSolver =
    options.useSolver ??
    (options.variety !== false &&
      inv.switch >= 2 &&
      inv.curve >= 12);
  if (useSolver) {
    tries++;
    stage('rewrite');
    const solution = solveNetwork({
      inventory: inv,
      target,
      seed: (options.seed ?? 1) ^ 0x9e3779b9,
      attempts: 24,
      timeBudgetMs: 1200,
    });
    if (solution) {
      if (inv.switch >= 2 && solution.counts.switch === 0) {
        // Не подменяем набор со стрелками пустым многоугольником.
      } else {
      const overpasses = countBridgeOverpasses(
        solution.pieces,
        solution.joints,
      );
      const fp = solution.fingerprint;
      let score = Math.abs(solution.total - target) * 6;
      if (solution.total < target) {
        score += (target - solution.total) * 1.5;
      }
      score -= solution.counts.switch * 20;
      score -= overpasses * 6;
      // Солверные сети — это отдельный класс форм, даём им шанс
      // появиться даже при чуть меньшем количестве деталей.
      score -= 90;
      if (avoid.has(fp)) score += 30;
      consider({
        build: {
          pieces: solution.pieces,
          joints: solution.joints,
          startPort: { piece: 0, port: 'a' },
          items: [],
          lenses: [],
        },
        counts: solution.counts,
        total: solution.total,
        fingerprint: fp,
        nameKey: solution.nameKey,
        score,
        lenses: Math.floor(solution.counts.switch / 2),
        overpasses,
        startEntry: 'a',
        solver: true,
        solverKind: 'rewrite',
      });
      }
    }
  }

  if (!candidates.length) {
    return {
      ok: false,
      reason: t(lang, 'gen.error.loop.title'),
      advice: t(lang, 'gen.error.loop.advice'),
      missingCurves: 0,
    };
  }

  // Полную проверку (маршрут, связность, зазоры) делаем только для лучших
  // кандидатов — так генерация остаётся быстрой.
  candidates.sort((a, b) => a.score - b.score);

  // Ротация семейств: сначала выбираем семейство, которое реже встречалось
  // в истории, затем — вариант, ближайший к цели и ещё не повторявшийся.
  // Так большой набор не застревает на маленькой «интересной» форме, а
  // путепровод/восьмёрка/dogbone всё равно получают свой черёд.
  const familyPriority: Record<string, number> = {
    splitOverpass: 0,
    overpass: 1,
    figureEight: 2,
    theta: 3,
    doubleLoop: 4,
    switchWeb: 5,
    triangleLoop: 5,
    squareLoop: 6,
    hexLoop: 7,
    dodecagon: 8,
    doublePassingLoop: 9,
    passingLoop: 10,
    bridgePassingLoop: 11,
    bridgeLoop: 12,
    crossingLoop: 13,
    clover: 9,
    doubleCrossover: 14,
    field: 15,
    longLoop: 16,
    stadium: 17,
    oval: 18,
    circle: 19,
  };
  const usage = options.nameKeyCounts ?? {};
  const interesting =
    options.variety === false
      ? []
      : candidates.filter(
          (c) =>
            c.nameKey in familyPriority &&
            options.fraction >= 0.5 &&
            (inv.switch < 2 ||
              c.counts.switch > 0 ||
              c.nameKey === 'overpass' ||
              c.nameKey === 'splitOverpass' ||
              c.nameKey === 'figureEight'),
        );
  const macroFamilies = new Set([
    'triangleLoop',
    'squareLoop',
    'hexLoop',
    'dodecagon',
  ]);
  const closest = (best: Candidate, cur: Candidate): Candidate => {
    if (
      options.maximizeSwitches !== false &&
      switchTarget >= 2 &&
      best.counts.switch !== cur.counts.switch
    ) {
      return cur.counts.switch > best.counts.switch ? cur : best;
    }
    // Солверную сеть предпочитаем, если она не проигрывает по количеству
    // больше чем на 20 деталей: это отдельный класс форм.
    if (
      switchTarget >= 2 &&
      best.solver !== cur.solver &&
      Math.abs(
        Math.abs(best.total - target) - Math.abs(cur.total - target),
      ) <= 20
    ) {
      return cur.solver ? cur : best;
    }
    // Общий matching предпочитаем фиксированной порт-графовой сети.
    if (
      switchTarget >= 2 &&
      best.matching !== cur.matching &&
      (best.matching || cur.matching)
    ) {
      const matched = best.matching ? best : cur;
      // Приоритет matching над шаблонами оставляем для сетей с
      // пересечением; для сетей только из стрелок пусть решает ротация.
      if (matched.counts.crossing > 0) {
        const diff = Math.abs(
          Math.abs(best.total - target) - Math.abs(cur.total - target),
        );
        if (diff <= 60) return cur.matching ? cur : best;
      }
    }
    // Тету с общим участком предпочитаем другим формам с тем же числом
    // стрелок, если она не проигрывает по количеству больше чем на 30 деталей.
    if (
      switchTarget >= 2 &&
      (best.solverKind === 'theta') !== (cur.solverKind === 'theta')
    ) {
      const diff = Math.abs(
        Math.abs(best.total - target) - Math.abs(cur.total - target),
      );
      if (diff <= 30) {
        return cur.solverKind === 'theta' ? cur : best;
      }
    }
    // Порт-графовую сеть предпочитаем rewrite-многоугольнику, если
    // она не проигрывает по количеству больше чем на 20 деталей.
    if (
      switchTarget >= 2 &&
      best.solverKind !== cur.solverKind &&
      (best.solverKind === 'port' || cur.solverKind === 'port')
    ) {
      const diff = Math.abs(
        Math.abs(best.total - target) - Math.abs(cur.total - target),
      );
      if (diff <= 20) {
        return cur.solverKind === 'port' ? cur : best;
      }
    }
    // При равном числе стрелок предпочитаем явно не круглые формы.
    const bMacro = macroFamilies.has(best.nameKey);
    const cMacro = macroFamilies.has(cur.nameKey);
    if (switchTarget >= 2 && bMacro !== cMacro) {
      return cMacro ? cur : best;
    }
    const bDev = Math.abs(best.total - target);
    const cDev = Math.abs(cur.total - target);
    if (Math.abs(cDev - bDev) > 8) return cDev < bDev ? cur : best;
    const bNovel = !avoid.has(best.fingerprint);
    const cNovel = !avoid.has(cur.fingerprint);
    if (bNovel !== cNovel) return cNovel ? cur : best;
    if (cDev !== bDev) return cDev < bDev ? cur : best;
    const bp = familyPriority[best.nameKey] ?? 99;
    const cp = familyPriority[cur.nameKey] ?? 99;
    if (cp !== bp) return cp < bp ? cur : best;
    return cur.score < best.score ? cur : best;
  };
  const signatureFamilies = new Set([
    'splitOverpass',
    'overpass',
    'figureEight',
    'theta',
    'doubleLoop',
    'switchWeb',
    'dodecagon',
    'hexLoop',
    'squareLoop',
    'triangleLoop',
  ]);
  let preferred: Candidate | undefined;
  if (interesting.length) {
    const large = interesting.filter((c) => c.total >= target * 0.5);
    const unusedSignature = interesting.filter(
      (c) =>
        signatureFamilies.has(c.nameKey) && (usage[c.nameKey] ?? 0) === 0,
    );
    if (
      large.length &&
      (options.maxSeenTotal ?? 0) < target * 0.5
    ) {
      // Пока в истории нет трека, сопоставимого с целью, строим самый
      // близкий крупный трек, а не маленькую «интересную» форму.
      preferred = large.reduce(closest);
    } else if (unusedSignature.length) {
      // Затем — сигнатурные формы: раздвинутый/обычный путепровод,
      // восьмёрка, двойная петля.
      preferred = unusedSignature.reduce((best, cur) => {
        const bp = familyPriority[best.nameKey] ?? 99;
        const cp = familyPriority[cur.nameKey] ?? 99;
        if (cp !== bp) return cp < bp ? cur : best;
        return closest(best, cur);
      });
    } else {
      preferred = interesting.reduce((best, cur) => {
        const bk = usage[best.nameKey] ?? 0;
        const ck = usage[cur.nameKey] ?? 0;
        if (ck !== bk) return ck < bk ? cur : best;
        return closest(best, cur);
      });
    }
  }
  if (options.preferOverpass) {
    const over = candidates.find((c) => c.overpasses > 0);
    if (over) preferred = over;
  }
  if (options.preferChords) {
    const chord = candidates.find((c) => c.lenses > 0);
    if (chord) preferred = chord;
  }

  // Даже если скоринг выбрал «круглый» вариант, даём шанс треку
  // с максимальным числом стрелок.
  let switchBest: Candidate | undefined;
  if (options.maximizeSwitches !== false && switchTarget >= 2) {
    const topSwitch = Math.max(...candidates.map((c) => c.counts.switch));
    if (topSwitch > 0) {
      switchBest = candidates
        .filter((c) => c.counts.switch === topSwitch)
        .reduce(closest);
    }
  }
  const ordered = preferred
    ? [
        preferred,
        ...(switchBest && switchBest !== preferred ? [switchBest] : []),
        ...candidates.filter((c) => c !== preferred && c !== switchBest),
      ]
    : [
        ...(switchBest ? [switchBest] : []),
        ...candidates.filter((c) => c !== switchBest),
      ];

  let chosen: Candidate | null = null;
  let chosenCheck: LayoutCheck | null = null;
  for (const candidate of ordered.slice(0, 32)) {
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
      reason: t(lang, 'gen.error.loop.title'),
      advice: t(lang, 'gen.error.loop.advice'),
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
    name: layoutName(lang, chosen.nameKey, ''),
    nameKey: chosen.nameKey,
    overpasses: chosen.overpasses,
    flexMm: chosen.flexMm,
    bridgeSpan: chosen.bridgeSpan,
    source: chosen.solver ? 'solver' : undefined,
    solverKind: chosen.solverKind,
    matching: chosen.matching,
    lapsToCover: chosenCheck.lapsToCover,
    startEntry: chosen.startEntry,
  };

  let note: string | undefined;
  const unusedStraights =
    inv.straight + inv.level - chosen.counts.straight - chosen.counts.level;
  const unusedCurves = inv.curve - chosen.counts.curve;
  const unusedSwitches = inv.switch - chosen.counts.switch;
  const unusedBridges = inv.bridge - chosen.counts.bridge;
  const unusedBits: string[] = [];
  if (unusedCurves > 0) {
    unusedBits.push(countUnit(lang, unusedCurves, 'curve'));
  }
  if (unusedStraights > 0) {
    unusedBits.push(countUnit(lang, unusedStraights, 'straight'));
  }
  if (unusedSwitches > 0) {
    unusedBits.push(countUnit(lang, unusedSwitches, 'switch'));
  }
  if (unusedBridges > 0) {
    unusedBits.push(countUnit(lang, unusedBridges, 'bridge'));
  }
  const varietyPick =
    !!preferred && preferred.nameKey !== candidates[0]?.nameKey;
  if (varietyPick && chosen.total < target - 6) {
    note = t(lang, 'gen.note.variety', {
      n: chosen.total,
      target,
    });
    if (unusedBits.length) {
      note +=
        ' ' + t(lang, 'gen.note.left', { items: unusedBits.join(', ') });
    }
  } else if (chosen.total > target) {
    note =
      target < 12
        ? t(lang, 'gen.note.min', { n: chosen.total })
        : t(lang, 'gen.note.over', {
            n: chosen.total,
            target,
          });
  } else if (chosen.total < target) {
    note = t(lang, 'gen.note.closest', {
      n: chosen.total,
      target,
    });
    if (target - chosen.total > 6) {
      note += ' ' + t(lang, 'gen.note.limit');
      if (options.fraction >= 1 && unusedBits.length) {
        note +=
          ' ' + t(lang, 'gen.note.remaining', { items: unusedBits.join(', ') });
      }
    }
  } else if (
    unusedStraights + unusedCurves + unusedSwitches + unusedBridges > 0 &&
    options.fraction >= 1
  ) {
    note = t(lang, 'gen.note.left', { items: unusedBits.join(', ') });
  }

  if (chosen.overpasses > 0 && chosen.counts.switch === 0 && inv.switch > 0) {
    note = (note ? note + ' ' : '') + t(lang, 'gen.note.overpassNoSwitches');
  }

  if (chosen.bridgeSpan && chosen.bridgeSpan > 0) {
    note =
      (note ? note + ' ' : '') +
      t(lang, 'gen.note.splitBridge', {
        straights: countUnit(lang, chosen.bridgeSpan, 'straight'),
      });
  }

  if (chosen.flexMm) {
    const mm = Math.round(chosen.flexMm * 10) / 10;
    note =
      (note ? note + ' ' : '') + t(lang, 'gen.note.flex', { mm: String(mm) });
  }

  if (chosen.solverKind === 'theta') {
    note = (note ? note + ' ' : '') + t(lang, 'gen.note.theta');
    if (chosen.counts.bridge > 0) {
      note = (note ? note + ' ' : '') + t(lang, 'gen.note.thetaBridge');
    }
  }

  if (chosen.matching) {
    note = (note ? note + ' ' : '') + t(lang, 'gen.note.matching');
  }

  const clearance = minimumClearance(chosen.build.pieces, chosen.build.joints);
  if (
    chosen.overpasses === 0 &&
    !chosen.flexMm &&
    clearance < 65 &&
    clearance > 0
  ) {
    note = (note ? note + ' ' : '') + t(lang, 'gen.note.gap');
  }

  const simpleOval =
    chosen.counts.switch === 0 &&
    chosen.counts.bridge === 0 &&
    chosen.counts.curve === 12 &&
    chosen.counts.straight + chosen.counts.level === 2;
  const seen = options.seen ?? avoid;
  let repeatKind: 'history' | 'simple-oval' | undefined;
  if (simpleOval && options.seenSimpleOval) {
    repeatKind = 'simple-oval';
  } else if (seen.has(layout.fingerprint)) {
    repeatKind = 'history';
  }

  return {
    ok: true,
    layout,
    check: chosenCheck,
    target,
    tries,
    usedSwitches: chosen.counts.switch > 0,
    varietyPick,
    repeated: !!repeatKind,
    repeatKind,
    note,
  };
}

export function expectedTarget(inv: Inventory, fraction: number): number {
  return Math.round(inventoryTotal(inv) * fraction);
}

/** Только подсказки про стрелки: вынесены в иконку «!» рядом с деталью. */
export function switchRecommendation(
  inv: Inventory,
  lang: Lang = 'ru',
): string | null {
  const maxSwitchPairs = Math.min(
    Math.floor((inv.curve - 12) / 4),
    Math.floor(inv.switch / 2),
    12,
  );
  const maxSwitches = maxSwitchPairs * 2;
  if (inv.switch >= 2 && maxSwitches === 0) {
    return t(lang, 'gen.rec.switchNoRoom');
  }
  if (maxSwitches >= 2 && inv.switch > maxSwitches) {
    return t(lang, 'gen.rec.switchLimit', {
      curves: inv.curve,
      max: countUnit(lang, maxSwitches, 'switch'),
      extra: countUnit(lang, inv.switch - maxSwitches, 'switch'),
    });
  }
  if (inv.switch >= 2 && inv.straight + inv.level < 4 && inv.curve < 20) {
    return t(lang, 'gen.rec.switches');
  }
  return null;
}

export function recommendation(
  inv: Inventory,
  lang: Lang = 'ru',
): string | null {
  if (inv.curve < 12) {
    return t(lang, 'gen.rec.curves', {
      n: countUnit(lang, 12 - inv.curve, 'curve'),
    });
  }
  if (inv.bridge > 0 && inv.straight + inv.level < 8) {
    return t(lang, 'gen.rec.bridge');
  }
  const maxSwitchPairs = Math.min(
    Math.floor((inv.curve - 12) / 4),
    Math.floor(inv.switch / 2),
    12,
  );
  const maxSwitches = maxSwitchPairs * 2;
  if (inv.switch >= 2 && maxSwitches === 0) {
    return t(lang, 'gen.rec.switchNoRoom');
  }
  if (maxSwitches >= 2 && inv.switch > maxSwitches) {
    return t(lang, 'gen.rec.switchLimit', {
      curves: inv.curve,
      max: countUnit(lang, maxSwitches, 'switch'),
      extra: countUnit(lang, inv.switch - maxSwitches, 'switch'),
    });
  }
  if (inv.switch >= 2 && inv.straight + inv.level < 4 && inv.curve < 20) {
    return t(lang, 'gen.rec.switches');
  }
  return null;
}
