import { countPieces } from '../domain/builder';
import type { Counts, Inventory, Joint, PieceModel } from '../domain/types';
import { checkLayout, hasCollisions, layoutFingerprint, type LayoutCheck } from '../domain/verify';
import { pieceById, portById, STANDARD_CATALOG } from './catalog';
import { Alg } from './exact';
import { ExactLayout } from './layout';
import { stepExact, type ExactPose } from './pose';
import { convert } from './wye';

export interface CrossingSolution {
  exact: ExactLayout;
  pieces: PieceModel[];
  joints: Joint[];
  counts: Counts;
  total: number;
  fingerprint: string;
  check: LayoutCheck;
  forcedMm: number;
  /** Последовательности, которыми соединены пары портов пересечения. */
  variant?: { first: string; second: string };
}

export interface CrossingSearchOptions {
  /** Максимальный зазор на одном стыке, мм. */
  maxGap?: number;
  /** Максимальная длина пути S/L/R на одну половину. */
  maxDepth?: number;
  maxResults?: number;
  timeMs?: number;
  seed?: number;
}

interface NearPath {
  seq: string;
  curve: number;
  straight: number;
  gap: number;
}

const PATH_CACHE = new Map<string, NearPath[]>();

function cachedNearPaths(
  label: string,
  from: ExactPose,
  to: ExactPose,
  maxDepth: number,
  maxGap: number,
  maxCurve: number,
  maxStraight: number,
  deadline: number,
): NearPath[] {
  const key = `${label}|${maxDepth}|${maxGap}|${maxCurve}|${maxStraight}`;
  const hit = PATH_CACHE.get(key);
  if (hit) return hit;
  const paths = enumerateNearPaths(
    from,
    to,
    maxDepth,
    maxGap,
    maxCurve,
    maxStraight,
    deadline,
  );
  PATH_CACHE.set(key, paths);
  return paths;
}

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Все пути S/L/R от from до to, которые заканчиваются правильным
 * направлением и промахиваются по позиции не больше maxGap.
 *
 * Точного нулевого замыкания у 6376 нет: две дорожки пересечения лежат
 * в разных классах достижимости стандартных 30°-деталей. Поэтому
 * зазор — измеряемая величина, а не допуск «на глаз».
 */
function enumerateNearPaths(
  from: ExactPose,
  to: ExactPose,
  maxDepth: number,
  maxGap: number,
  maxCurve: number,
  maxStraight: number,
  deadline: number,
): NearPath[] {
  const out: NearPath[] = [];
  const seen = new Set<string>();
  const dfs = (
    pose: ExactPose,
    seq: string,
    curve: number,
    straight: number,
  ): void => {
    if (out.length >= 400 || Date.now() > deadline) return;
    const dx = pose.x.sub(to.x).toNumber();
    const dy = pose.y.sub(to.y).toNumber();
    const gap = Math.hypot(dx, dy);
    if (
      seq.length > 0 &&
      (pose.h + 12) % 24 === to.h &&
      gap <= maxGap
    ) {
      if (!seen.has(seq)) {
        seen.add(seq);
        out.push({ seq, curve, straight, gap });
      }
      return;
    }
    if (seq.length >= maxDepth) return;
    const remaining = maxDepth - seq.length;
    if (gap - remaining * 133 > maxGap) return;
    for (const ch of ['S', 'L', 'R'] as const) {
      const nextCurve = curve + (ch === 'S' ? 0 : 1);
      const nextStraight = straight + (ch === 'S' ? 1 : 0);
      if (nextCurve > maxCurve || nextStraight > maxStraight) continue;
      dfs(stepExact(pose, ch), seq + ch, nextCurve, nextStraight);
    }
  };
  dfs(from, '', 0, 0);
  return out;
}

function applyPath(
  layout: ExactLayout,
  from: { piece: number; port: string },
  seq: string,
  curve: typeof STANDARD_CATALOG.pieces[number],
  straight: typeof STANDARD_CATALOG.pieces[number],
): { piece: number; port: string } {
  let cur = from;
  for (const ch of seq) {
    const type = ch === 'S' ? straight : curve;
    const pose = layout.port(cur.piece, cur.port);
    const kind = portById(layout.pieces[cur.piece].type, cur.port)!.kind;
    const entry = ch === 'R' ? 'b' : 'a';
    const next = layout.attach(type, entry, pose, kind, cur);
    cur = { piece: next.id, port: ch === 'R' ? 'a' : 'b' };
  }
  return cur;
}

function toSolution(
  layout: ExactLayout,
  forcedMm: number,
  variant: { first: string; second: string },
): CrossingSolution | null {
  let converted: { pieces: PieceModel[]; joints: Joint[] };
  try {
    converted = convert(layout);
  } catch {
    return null;
  }
  if (hasCollisions(converted.pieces, converted.joints)) return null;
  const check = checkLayout(converted.pieces, converted.joints, {
    piece: 0,
    entry: 'a',
  });
  if (!check.ok) return null;
  const counts = countPieces(converted.pieces);
  return {
    exact: layout,
    pieces: converted.pieces,
    joints: converted.joints,
    counts,
    total:
      counts.straight +
      counts.curve +
      counts.switch +
      counts.level +
      counts.crossing +
      counts.bridge * 4,
    fingerprint: layoutFingerprint(converted.pieces),
    check,
    forcedMm,
    variant,
  };
}

/**
 * Много разных замкнутых восьмёрок с X-пересечением.
 *
 * Каждая половина — путь S/L/R от одного порта пересечения к другому.
 * Комбинируются разные длины/формы; зазор на каждом стыке измеряется
 * и попадает в forcedMm. Все остальные стыки точные.
 */
export function solveCrossingNetworks(
  inv: Inventory,
  options: CrossingSearchOptions = {},
): CrossingSolution[] {
  if (inv.crossing < 1) return [];
  const maxGap = options.maxGap ?? 5;
  const maxDepth = options.maxDepth ?? 16;
  const maxResults = options.maxResults ?? 20;
  // Перебор путей не должен съедать бюджет комбинирования: на медленной
  // машине он может занять больше секунды.
  const enumerateDeadline = Date.now() + 10000;
  const rng = makeRng(options.seed ?? 1);
  const crossing = pieceById(STANDARD_CATALOG, 'crossing')!;
  const curve = pieceById(STANDARD_CATALOG, 'curve')!;
  const straight = pieceById(STANDARD_CATALOG, 'straight')!;

  const base = new ExactLayout();
  const c = base.place(crossing, Alg.zero, Alg.zero, Alg.zero, 0);
  const b = base.port(c.id, 'b');
  const cc = base.port(c.id, 'c');
  const d = base.port(c.id, 'd');
  const a = base.port(c.id, 'a');

  const maxCurve = Math.min(inv.curve, 80);
  const maxStraight = Math.min(inv.straight, 30);
  const firstPaths = cachedNearPaths(
    'bc',
    b,
    cc,
    maxDepth,
    maxGap,
    maxCurve,
    maxStraight,
    enumerateDeadline,
  ).slice();
  const secondPaths = cachedNearPaths(
    'da',
    d,
    a,
    maxDepth,
    maxGap,
    maxCurve,
    maxStraight,
    enumerateDeadline,
  ).slice();
  if (!firstPaths.length || !secondPaths.length) {
    // Страховка: классическая восьмёрка всегда доступна.
    const classicFirst = 'RRRRSRRRRRRRL';
    const classicSecond = 'RLLLLLLLSLLLL';
    if (!firstPaths.length) {
      firstPaths.push({ seq: classicFirst, curve: 12, straight: 1, gap: 4.595 });
    }
    if (!secondPaths.length) {
      secondPaths.push({ seq: classicSecond, curve: 12, straight: 1, gap: 4.595 });
    }
  }

  const deadline = Date.now() + (options.timeMs ?? 2500);

  shuffle(firstPaths, rng);
  shuffle(secondPaths, rng);

  const results: CrossingSolution[] = [];
  const seen = new Set<string>();
  for (const first of firstPaths) {
    for (const second of secondPaths) {
      if (results.length >= maxResults || Date.now() > deadline) break;
      if (first.curve + second.curve > inv.curve) continue;
      if (first.straight + second.straight > inv.straight) continue;
      const layout = new ExactLayout();
      const placed = layout.place(crossing, Alg.zero, Alg.zero, Alg.zero, 0);
      try {
        const end1 = applyPath(
          layout,
          { piece: placed.id, port: 'b' },
          first.seq,
          curve,
          straight,
        );
        const g1 = layout.connectForced(
          end1,
          { piece: placed.id, port: 'c' },
          maxGap,
        );
        if (g1 === null) continue;
        const end2 = applyPath(
          layout,
          { piece: placed.id, port: 'd' },
          second.seq,
          curve,
          straight,
        );
        const g2 = layout.connectForced(
          end2,
          { piece: placed.id, port: 'a' },
          maxGap,
        );
        if (g2 === null) continue;
        const solution = toSolution(layout, g1 + g2, {
          first: first.seq,
          second: second.seq,
        });
        if (!solution || seen.has(solution.fingerprint)) continue;
        seen.add(solution.fingerprint);
        results.push(solution);
      } catch {
        // откат: следующая комбинация
      }
    }
    if (results.length >= maxResults || Date.now() > deadline) break;
  }
  return results;
}

/**
 * Классическая восьмёрка с X-пересечением: короткий частный случай
 * общего поиска. Оставлена для тестов и как стабильный fallback.
 */
export function solveCrossingFigureEight(): CrossingSolution | null {
  const solutions = solveCrossingNetworks(
    {
      straight: 2,
      curve: 24,
      switch: 0,
      level: 0,
      crossing: 1,
      bridge: 0,
    },
    { maxResults: 4, maxDepth: 13, maxGap: 5, timeMs: 1200, seed: 1 },
  );
  return solutions[0] ?? null;
}
