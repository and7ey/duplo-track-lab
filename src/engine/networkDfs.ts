import { countPieces } from '../domain/builder';
import type { Counts, Inventory, Joint, PieceModel } from '../domain/types';
import { checkLayout, hasCollisions, layoutFingerprint } from '../domain/verify';
import { connectorsMate, pieceById, portById, STANDARD_CATALOG } from './catalog';
import { ExactLayout } from './layout';
import { Alg } from './exact';
import { stepExact } from './pose';
import { convert, placeWye, type WyeNode } from './wye';
import { validateExactLayout } from './validate';
import { approachKey, buildReachTable, buildResourceReachTable, pathCosts, type ReachCost } from './reachability';
import { reverseClosureFeasible, type ReversePort } from './reverseJunctions';

export interface NetworkDfsOptions {
  start?: 'wye' | 'crossing';
  lookahead?: number;
  /** Точная проверка замыкания по остаткам инвентаря (по умолчанию включена). */
  reversePrune?: boolean;
  /** Горизонт таблицы ресурсной достижимости, шагов. */
  reverseHorizon?: number;
  /** Достраивать зазоры путями S/L/R (по умолчанию включено). */
  fillGaps?: boolean;
  /** Полный обратный решатель по развязкам как точное отсечение. */
  reverseJunctions?: boolean;
  /** Лимит узлов обратного решателя на состояние. */
  reverseNodes?: number;
  /** Лимит времени обратного решателя на состояние, мс. */
  reverseTimeMs?: number;
  maxPieces?: number;
  maxNodes?: number;
  maxResults?: number;
  timeMs?: number;
  seed?: number;
  /** Счётчики отсечения (для тестов и бенчмарков). */
  stats?: NetworkDfsStats;
}

export interface NetworkDfsStats {
  reverseChecks: number;
  reversePruned: number;
  /** Проверки фазы роста: хватает ли стрелок/прямых на обязательные развязки. */
  growthChecks: number;
  growthPruned: number;
  /** Поиск завершился сам, а не по лимиту времени/узлов/результатов. */
  exhausted: boolean;
  /** Проверки полным обратным решателем по развязкам. */
  reverseExactChecks: number;
  reverseExactPruned: number;
  reverseExactUnknown: number;
}

export interface NetworkDfsSolution {
  exact: ExactLayout;
  pieces: PieceModel[];
  joints: Joint[];
  counts: Counts;
  total: number;
  fingerprint: string;
  check: ReturnType<typeof checkLayout>;
  nodes: number;
}

interface OpenPort {
  piece: number;
  port: string;
}

interface WyeState {
  node: WyeNode;
  open: Set<string>;
}

const CURVE = pieceById(STANDARD_CATALOG, 'curve')!;
const STRAIGHT = pieceById(STANDARD_CATALOG, 'straight')!;
const CROSSING = pieceById(STANDARD_CATALOG, 'crossing')!;
const LEVEL = pieceById(STANDARD_CATALOG, 'level')!;
const key = (p: OpenPort) => `${p.piece}.${p.port}`;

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

function addRun(
  layout: ExactLayout,
  from: OpenPort,
  k: number,
  rng: () => number,
): { end: OpenPort; usedStraight: number; usedLevel: number } | null {
  let cur = from;
  let usedStraight = 0;
  let usedLevel = 0;
  for (let i = 0; i < k; i++) {
    const level = rng() < 0.3;
    const type = level ? LEVEL : STRAIGHT;
    const pose = layout.port(cur.piece, cur.port);
    const kind = portById(layout.pieces[cur.piece].type, cur.port)!.kind;
    try {
      const next = layout.attach(type, 'a', pose, kind, cur);
      cur = { piece: next.id, port: 'b' };
      if (level) usedLevel++;
      else usedStraight++;
    } catch {
      return null;
    }
  }
  return { end: cur, usedStraight, usedLevel };
}

function addBalloon(
  layout: ExactLayout,
  wye: WyeNode,
): { usedCurve: number } | null {
  let cur: OpenPort = wye.stems.b;
  for (let i = 0; i < 10; i++) {
    const pose = layout.port(cur.piece, cur.port);
    const kind = portById(layout.pieces[cur.piece].type, cur.port)!.kind;
    try {
      const next = layout.attach(CURVE, 'b', pose, kind, cur);
      cur = { piece: next.id, port: 'a' };
    } catch {
      return null;
    }
  }
  try {
    layout.connect(cur, wye.stems.c);
    return { usedCurve: 10 };
  } catch {
    return null;
  }
}

/**
 * Точный сетевой DFS из трёхходовых развязок.
 *
 * Состояние: ExactLayout, открытые стебли и счётчики деталей.
 * Действия: вырастить ещё одну развязку, замкнуть два стебля петлёй,
 * соединить два открытых порта точным стыком. Порт выбирается по MCV,
 * неудачные ветки откатываются.
 */
export function solveNetworkDfs(
  inv: Inventory,
  options: NetworkDfsOptions = {},
): NetworkDfsSolution[] {
  if (inv.switch < 3) return [];
  const maxPieces = options.maxPieces ?? 70;
  const maxNodes = options.maxNodes ?? 20000;
  const maxResults = options.maxResults ?? 3;
  const deadline = Date.now() + (options.timeMs ?? 5000);
  const reach = buildReachTable(options.lookahead ?? 6);
  const rng = makeRng(options.seed ?? 1);
  const available: Record<string, number> = {
    switch: inv.switch,
    curve: inv.curve,
    straight: inv.straight,
    level: inv.level,
    crossing: inv.crossing,
    bridge: inv.bridge,
  };
  const layout = new ExactLayout();
  const open: OpenPort[] = [];
  const wyes: WyeState[] = [];
  const crossingStart = options.start === 'crossing';
  if (crossingStart) {
    if (inv.crossing < 1) return [];
    const crossing = layout.place(CROSSING, Alg.zero, Alg.zero, Alg.zero, 0);
    available.crossing--;
    for (const p of CROSSING.ports) {
      if (p.kind !== 'sealed') open.push({ piece: crossing.id, port: p.id });
    }
  } else {
    const root = placeWye(layout, null);
    if (!root) return [];
    available.switch -= 3;
    open.push(root.stems.a, root.stems.b, root.stems.c);
    wyes.push({
      node: root,
      open: new Set([
        key(root.stems.a),
        key(root.stems.b),
        key(root.stems.c),
      ]),
    });
  }
  const startEntry = crossingStart ? 'a' : 'stem';
  const results: NetworkDfsSolution[] = [];
  const seen = new Set<string>();
  const visited = new Set<string>();
  let nodes = 0;
  const stats = options.stats;
  if (stats) {
    stats.reverseChecks = 0;
    stats.reversePruned = 0;
    stats.growthChecks = 0;
    stats.growthPruned = 0;
    stats.exhausted = false;
    stats.reverseExactChecks = 0;
    stats.reverseExactPruned = 0;
    stats.reverseExactUnknown = 0;
  }
  const horizon = options.reverseHorizon ?? 10;
  let resourceTable: ReturnType<typeof buildResourceReachTable> | null = null;

  const isBalloonPair = (a: OpenPort, b: OpenPort): boolean =>
    wyes.some((w) => {
      const ka = key(w.node.stems.b);
      const kb = key(w.node.stems.c);
      return (
        w.open.has(ka) &&
        w.open.has(kb) &&
        ((key(a) === ka && key(b) === kb) ||
          (key(a) === kb && key(b) === ka))
      );
    });

  /**
   * Кратчайшая последовательность S/L/R, которая доводит путь из from
   * до одного из target-портов, не выходя за остаток кривых и прямых.
   * Возвращает null, если пути в пределах горизонта нет.
   */
  const findPathSequence = (
    from: OpenPort,
    targets: OpenPort[],
    budget: ReachCost,
    maxSteps: number,
  ): { seq: ('S' | 'L' | 'R')[]; to: OpenPort } | null => {
    const targetPoses = targets.map((t) => ({
      port: t,
      pose: layout.port(t.piece, t.port),
    }));
    const start = layout.port(from.piece, from.port);
    interface PathNode {
      pose: typeof start;
      seq: ('S' | 'L' | 'R')[];
      curve: number;
      straight: number;
    }
    const queue: PathNode[] = [
      { pose: start, seq: [], curve: 0, straight: 0 },
    ];
    const seen = new Map<string, ReachCost[]>();
    seen.set(`${start.x.toString()}|${start.y.toString()}|${start.h}`, [
      { curve: 0, straight: 0 },
    ]);
    const mating = (a: typeof start, b: typeof start) =>
      a.x.equals(b.x) &&
      a.y.equals(b.y) &&
      a.z.equals(b.z) &&
      (a.h + 12) % 24 === b.h;
    for (let head = 0; head < queue.length; head++) {
      const node = queue[head];
      if (node.seq.length > 0) {
        const hit = targetPoses.find((t) => mating(node.pose, t.pose));
        if (hit) return { seq: node.seq, to: hit.port };
      }
      if (node.seq.length >= maxSteps) continue;
      for (const ch of ['S', 'L', 'R'] as const) {
        const cost = {
          curve: node.curve + (ch === 'S' ? 0 : 1),
          straight: node.straight + (ch === 'S' ? 1 : 0),
        };
        if (cost.curve > budget.curve || cost.straight > budget.straight) {
          continue;
        }
        const pose = stepExact(node.pose, ch);
        const k = `${pose.x.toString()}|${pose.y.toString()}|${pose.h}`;
        const known = seen.get(k) ?? [];
        if (
          known.some(
            (c) => c.curve <= cost.curve && c.straight <= cost.straight,
          )
        ) {
          continue;
        }
        const kept = known.filter(
          (c) => !(cost.curve <= c.curve && cost.straight <= c.straight),
        );
        kept.push(cost);
        seen.set(k, kept);
        queue.push({
          pose,
          seq: [...node.seq, ch],
          curve: cost.curve,
          straight: cost.straight,
        });
      }
    }
    return null;
  };

  /**
   * Точная проверка: можно ли закрыть все открытые порты точными стыками,
   * петлями и путями S/L/R из оставшихся кривых и прямых в пределах горизонта.
   * Применяется, когда новых развязок и пересечений поставить уже нельзя —
   * тогда это полный перебор вариантов замыкания.
   *
   * Пути S/L/R — ровно те действия, которые умеет DFS (плюс стык и петля),
   * поэтому если проверка не нашла ни одного варианта, DFS тоже не сможет
   * закрыться.
   */
  const currentBudget = (): ReachCost => ({
    curve: available.curve,
    straight: available.straight + available.level,
  });

  /** Стоимости закрыть пару портов стыком, петлёй или путём S/L/R. */
  const pairCosts = (
    a: OpenPort,
    b: OpenPort,
    budget: ReachCost,
  ): ReachCost[] => {
    const pa = layout.port(a.piece, a.port);
    const pb = layout.port(b.piece, b.port);
    if (
      pa.x.equals(pb.x) &&
      pa.y.equals(pb.y) &&
      pa.z.equals(pb.z) &&
      (pa.h + 12) % 24 === pb.h
    ) {
      return [{ curve: 0, straight: 0 }];
    }
    if (budget.curve >= 10 && isBalloonPair(a, b)) {
      return [{ curve: 10, straight: 0 }];
    }
    if (!resourceTable) resourceTable = buildResourceReachTable(horizon);
    return pathCosts(resourceTable, pa, pb, budget);
  };

  const canCloseRemaining = (): boolean => {
    const budget = currentBudget();
    if (open.length % 2 !== 0) return false;
    if (open.length === 0) return true;

    const edge = (a: OpenPort, b: OpenPort): ReachCost[] =>
      pairCosts(a, b, budget);

    const memo = new Map<string, boolean>();
    const solve = (
      remaining: OpenPort[],
      curve: number,
      straight: number,
    ): boolean => {
      if (!remaining.length) return true;
      const memoKey =
        remaining.map(key).sort().join(';') + `|${curve}|${straight}`;
      const known = memo.get(memoKey);
      if (known !== undefined) return known;
      let best: { at: number; options: { j: number; cost: ReachCost }[] } | null =
        null;
      for (let i = 0; i < remaining.length; i++) {
        const options: { j: number; cost: ReachCost }[] = [];
        for (let j = 0; j < remaining.length; j++) {
          if (i === j) continue;
          for (const cost of edge(remaining[i], remaining[j])) {
            if (cost.curve <= curve && cost.straight <= straight) {
              options.push({ j, cost });
            }
          }
        }
        if (!options.length) {
          memo.set(memoKey, false);
          return false;
        }
        if (!best || options.length < best.options.length) {
          best = { at: i, options };
        }
      }
      if (!best) return true;
      for (const { j, cost } of best.options) {
        const next = remaining.filter(
          (_, index) => index !== best!.at && index !== j,
        );
        if (
          solve(next, curve - cost.curve, straight - cost.straight)
        ) {
          memo.set(memoKey, true);
          return true;
        }
      }
      memo.set(memoKey, false);
      return false;
    };
    return solve(open.slice(), budget.curve, budget.straight);
  };


  /**
   * Отсечение фазы роста. Порт, у которого нет ни одного партнёра для
   * стыка/петли/пути, обязан быть расширен развязкой. Одна развязка
   * тратит 3 стрелки и минимум 2 прямые и может закрыть не более трёх
   * таких «одиноких» портов (сам порт и два новых стебля). Поэтому
   * ceil(isolated / 3) развязок — нижняя оценка расхода; если стрелок
   * или прямых меньше, состояние гарантированно мёртвое.
   */
  const growthFeasible = (): boolean => {
    if (open.length === 0) return true;
    // Пересечение тоже умеет расширять одинокий порт (1 crossing, 0 стрелок),
    // поэтому при его наличии нижняя оценка по развязкам недействительна.
    if (available.crossing >= 1) return true;
    const budget = currentBudget();
    let isolated = 0;
    for (let i = 0; i < open.length; i++) {
      let hasPartner = false;
      for (let j = 0; j < open.length; j++) {
        if (i === j) continue;
        if (pairCosts(open[i], open[j], budget).length) {
          hasPartner = true;
          break;
        }
      }
      if (!hasPartner) isolated++;
    }
    if (isolated === 0) return true;
    const forks = Math.ceil(isolated / 3);
    if (available.switch < forks * 3) return false;
    if (available.straight + available.level < forks * 2) return false;
    return true;
  };

  const snapshot = () => ({
    pieces: layout.pieces.length,
    joints: layout.joints.length,
    open: open.slice(),
    wyes: wyes.map((w) => ({
      node: w.node,
      open: new Set(w.open),
    })),
    available: { ...available },
  });
  const restore = (s: ReturnType<typeof snapshot>) => {
    layout.pieces.length = s.pieces;
    layout.joints.length = s.joints;
    open.length = 0;
    open.push(...s.open);
    wyes.length = 0;
    wyes.push(...s.wyes);
    for (const k of Object.keys(available)) available[k] = s.available[k];
  };
  const removeOpen = (p: OpenPort) => {
    const k = key(p);
    const idx = open.findIndex((x) => key(x) === k);
    if (idx >= 0) open.splice(idx, 1);
    for (const w of wyes) {
      if (w.open.delete(k)) break;
    }
  };

  const finish = () => {
    const valid = validateExactLayout(layout);
    if (!valid.ok) return;
    let converted: { pieces: PieceModel[]; joints: Joint[] };
    try {
      converted = convert(layout);
    } catch {
      return;
    }
    if (hasCollisions(converted.pieces, converted.joints)) return;
    const check = checkLayout(converted.pieces, converted.joints, {
      piece: 0,
      entry: startEntry,
    });
    if (!check.ok) return;
    const counts = countPieces(converted.pieces);
    const fingerprint = layoutFingerprint(converted.pieces);
    if (seen.has(fingerprint)) return;
    seen.add(fingerprint);
    const exact = new ExactLayout();
    exact.pieces = layout.pieces.slice();
    exact.joints = layout.joints.slice();
    results.push({
      exact,
      pieces: converted.pieces,
      joints: converted.joints,
      counts,
      total: totalOf(counts),
      fingerprint,
      check,
      nodes,
    });
  };

  const wyeOf = (port: OpenPort): WyeState | undefined =>
    wyes.find((w) => w.open.has(key(port)));

  const actions = (port: OpenPort): number => {
    let n = 0;
    if (available.switch >= 3) n++;
    if (available.crossing >= 1) n++;
    const w = wyeOf(port);
    if (w) {
      const b = key(w.node.stems.b);
      const c = key(w.node.stems.c);
      const isBC =
        (port.piece === w.node.stems.b.piece && port.port === 'stem') ||
        (port.piece === w.node.stems.c.piece && port.port === 'stem');
      if (isBC && w.open.has(b) && w.open.has(c) && available.curve >= 10) {
        n++;
      }
    }
    for (const other of open) {
      if (other === port) continue;
      const pa = layout.port(port.piece, port.port);
      const pb = layout.port(other.piece, other.port);
      if (
        pa.x.equals(pb.x) &&
        pa.y.equals(pb.y) &&
        pa.z.equals(pb.z) &&
        (pa.h + 12) % 24 === pb.h
      ) {
        n++;
      }
    }
    return n;
  };

  const mcv = (): OpenPort | null => {
    let best: OpenPort | null = null;
    let bestScore = Infinity;
    for (const p of open) {
      let s = actions(p);
      if (open.length > 1) {
        const pa = layout.port(p.piece, p.port);
        let reachable = 0;
        for (const other of open) {
          if (other === p) continue;
          const pb = layout.port(other.piece, other.port);
          if (reach.has(approachKey(pa, pb))) reachable++;
        }
        s = s * 100 + reachable;
      }
      if (s < bestScore) {
        bestScore = s;
        best = p;
      }
    }
    return bestScore === 0 ? null : best;
  };

  const dfs = (): void => {
    if (
      Date.now() > deadline ||
      nodes++ > maxNodes ||
      results.length >= maxResults
    ) {
      return;
    }
    if (!open.length) {
      finish();
      return;
    }
    if (layout.pieces.length >= maxPieces) return;
    const stateKey = open
      .map((p) => {
        const pose = layout.port(p.piece, p.port);
        return `${pose.x.toString()}|${pose.y.toString()}|${pose.z.toString()}|${pose.h}`;
      })
      .sort()
      .join(';') + `|${available.switch}|${available.curve}|${available.straight}|${available.level}|${available.crossing}`;
    if (visited.has(stateKey)) return;
    visited.add(stateKey);
    const canGrowWye =
      available.switch >= 3 &&
      available.straight + available.level >= 2 &&
      layout.pieces.length + 5 <= maxPieces;
    if (
      options.reverseJunctions &&
      open.length > 0 &&
      open.length <= 6 &&
      Date.now() <= deadline
    ) {
      const reversePorts: ReversePort[] = open.map((p, id) => {
        const wyeIndex = wyes.findIndex(
          (w) =>
            key(w.node.stems.b) === key(p) || key(w.node.stems.c) === key(p),
        );
        const wye = wyes[wyeIndex];
        let role: 'b' | 'c' | undefined;
        if (wye) {
          role = key(wye.node.stems.b) === key(p) ? 'b' : 'c';
        }
        return {
          id,
          pose: layout.port(p.piece, p.port),
          ...(wyeIndex >= 0 ? { wye: wyeIndex } : {}),
          ...(role ? { role } : {}),
        };
      });
      const reverse = reverseClosureFeasible(
        reversePorts,
        {
          switch: available.switch,
          curve: available.curve,
          straight: available.straight + available.level,
          crossing: available.crossing,
        },
        {
          horizon: options.reverseHorizon ?? 10,
          maxNodes: options.reverseNodes ?? 4000,
          timeMs: options.reverseTimeMs ?? 25,
        },
      );
      if (stats) {
        stats.reverseExactChecks++;
        if (reverse.status === 'impossible') stats.reverseExactPruned++;
        if (reverse.status === 'unknown') stats.reverseExactUnknown++;
      }
      if (reverse.status === 'impossible') return;
    }
    if (options.reversePrune !== false && open.length > 1) {
      if (stats) stats.growthChecks++;
      if (!growthFeasible()) {
        if (stats) stats.growthPruned++;
        return;
      }
    }
    if (
      options.reversePrune !== false &&
      !canGrowWye &&
      available.crossing < 1
    ) {
      if (stats) stats.reverseChecks++;
      if (!canCloseRemaining()) {
        if (stats) stats.reversePruned++;
        return;
      }
    }
    const port = mcv();
    if (!port) return;
    const w = wyeOf(port);

    // 1. Петля, если это стебель развязки и оба B/C открыты.
    if (w) {
      const b = w.node.stems.b;
      const c = w.node.stems.c;
      const isB = port.piece === b.piece && port.port === b.port;
      const isC = port.piece === c.piece && port.port === c.port;
      if ((isB || isC) && w.open.has(key(b)) && w.open.has(key(c))) {
        if (available.curve >= 10) {
          const snap = snapshot();
          const balloon = addBalloon(layout, w.node);
          if (balloon) {
            available.curve -= balloon.usedCurve;
            removeOpen(b);
            removeOpen(c);
            dfs();
          }
          restore(snap);
          if (Date.now() > deadline || nodes > maxNodes || results.length >= maxResults) return;
        }
      }
    }

    // 2. Вырастить новую развязку.
    if (available.switch >= 3) {
      const lengths = shuffle([2, 3, 4, 5, 6], rng);
      for (const k of lengths) {
        if (
          available.straight + available.level < k ||
          layout.pieces.length + k + 3 > maxPieces
        ) {
          continue;
        }
        const snap = snapshot();
        const run = addRun(layout, port, k, rng);
        if (run) {
          available.straight -= run.usedStraight;
          available.level -= run.usedLevel;
          const child = placeWye(layout, run.end);
          if (child) {
            available.switch -= 3;
            removeOpen(port);
            open.push(child.stems.b, child.stems.c);
            wyes.push({
              node: child,
              open: new Set([key(child.stems.b), key(child.stems.c)]),
            });
            dfs();
          }
        }
        restore(snap);
        if (Date.now() > deadline || nodes > maxNodes || results.length >= maxResults) return;
      }
    }

    // 3. Поставить X-пересечение как узел.
    if (available.crossing >= 1) {
      const entries = CROSSING.ports.filter((p) => p.kind !== 'sealed');
      for (const entry of shuffle(entries, rng)) {
        const snap = snapshot();
        try {
          const pose = layout.port(port.piece, port.port);
          const kind = portById(layout.pieces[port.piece].type, port.port)!.kind;
          if (!connectorsMate(kind, entry.kind)) {
            restore(snap);
            continue;
          }
          const placed = layout.attach(CROSSING, entry.id, pose, kind, {
            piece: port.piece,
            port: port.port,
          });
          available.crossing--;
          removeOpen(port);
          for (const p of CROSSING.ports) {
            if (p.id === entry.id || p.kind === 'sealed') continue;
            open.push({ piece: placed.id, port: p.id });
          }
          dfs();
        } catch {
          // откат
        }
        restore(snap);
        if (Date.now() > deadline || nodes > maxNodes || results.length >= maxResults) return;
      }
    }

    // 4. Точный стык с другим открытым портом.
    const joins = shuffle(
      open.filter((other) => {
        if (other === port) return false;
        const pa = layout.port(port.piece, port.port);
        const pb = layout.port(other.piece, other.port);
        return (
          pa.x.equals(pb.x) &&
          pa.y.equals(pb.y) &&
          pa.z.equals(pb.z) &&
          (pa.h + 12) % 24 === pb.h
        );
      }),
      rng,
    );
    for (const other of joins) {
      const snap = snapshot();
      try {
        layout.connect(
          { piece: port.piece, port: port.port },
          { piece: other.piece, port: other.port },
        );
        removeOpen(port);
        removeOpen(other);
        dfs();
      } catch {
        // откат
      }
      restore(snap);
      if (Date.now() > deadline || nodes > maxNodes || results.length >= maxResults) return;
    }

    // 5. Достроить зазор путём S/L/R из остатков инвентаря.
    // Это действие делает ресурсную достижимость точной моделью замыкания:
    // если таблица не находит ни одного пути, состояние действительно мёртвое.
    if (options.fillGaps !== false && open.length > 1 && open.length <= 8) {
      const budget: ReachCost = {
        curve: available.curve,
        straight: available.straight + available.level,
      };
      const maxSteps = Math.min(
        horizon,
        budget.curve + budget.straight,
      );
      if (maxSteps > 0) {
        const others = shuffle(
          open.filter((other) => other !== port),
          rng,
        );
        const found = findPathSequence(port, others, budget, maxSteps);
        if (found) {
          const snap = snapshot();
          try {
            let cur = { piece: port.piece, port: port.port };
            let ok = true;
            for (const ch of found.seq) {
              const pose = layout.port(cur.piece, cur.port);
              const kind = portById(
                layout.pieces[cur.piece].type,
                cur.port,
              )!.kind;
              if (ch === 'S') {
                const type = available.straight > 0 ? STRAIGHT : LEVEL;
                if (type === STRAIGHT && available.straight <= 0) {
                  ok = false;
                  break;
                }
                if (type === LEVEL && available.level <= 0) {
                  ok = false;
                  break;
                }
                const placed = layout.attach(type, 'a', pose, kind, cur);
                if (type === STRAIGHT) available.straight--;
                else available.level--;
                cur = { piece: placed.id, port: 'b' };
              } else if (ch === 'L') {
                if (available.curve <= 0) {
                  ok = false;
                  break;
                }
                const placed = layout.attach(CURVE, 'a', pose, kind, cur);
                available.curve--;
                cur = { piece: placed.id, port: 'b' };
              } else {
                if (available.curve <= 0) {
                  ok = false;
                  break;
                }
                const placed = layout.attach(CURVE, 'b', pose, kind, cur);
                available.curve--;
                cur = { piece: placed.id, port: 'a' };
              }
            }
            if (ok) {
              layout.connect(cur, {
                piece: found.to.piece,
                port: found.to.port,
              });
              removeOpen(port);
              removeOpen(found.to);
              dfs();
            }
          } catch {
            // откат
          }
          restore(snap);
        }
      }
    }
  };

  dfs();
  if (stats) {
    stats.exhausted =
      results.length < maxResults &&
      Date.now() <= deadline &&
      nodes <= maxNodes;
  }
  return results;
}
