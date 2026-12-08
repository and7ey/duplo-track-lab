import { LayoutBuilder, countPieces } from './builder';
import { MM, rotate } from './geometry';
import {
  checkLayout,
  hasCollisions,
  layoutFingerprint,
  type LayoutCheck,
} from './verify';
import type {
  Counts,
  Inventory,
  Joint,
  PieceModel,
  PortRef,
} from './types';

/**
 * Движок «дерево трёхходовых разветвлений».
 *
 * В отличие от стадионной базы с вставленными разъездами, здесь нет
 * параметрической формы. Каждый узел — настоящая трёхходовая стрелочная
 * развязка из трёх стрелок (правило 11 с duplo-schienen.de: три стрелки
 * стыкуются концами напрямую). Развязка имеет три стебля, развёрнутых
 * на 120°; из них строится произвольное дерево, а каждый лист замыкается
 * классической разворотной петлёй (10 кривых, 300°).
 *
 * Геометрия развязки точная:
 *   A: (0, 0),      heading 0°
 *   B: (128√3, 128), heading 240°
 *   C: (128√3, −128), heading 120°
 *   стебли: A.stem (0,0) 180°, B.stem (128√3,128) 60°,
 *           C.stem (128√3,−128) 300°
 *   стыки: A.l–B.r, A.r–C.l, B.l–C.r.
 *
 * Стебли одной развязки образуют равносторонний треугольник со стороной
 * 256 мм; два стебля соединяются десятью кривыми (петля) без натяга.
 * Ребро между развязками — k прямых по 128 мм (k ≥ 2), поэтому форма
 * дерева и длины рёбер задаются генератором, а не шаблоном.
 */

const W = MM.straight * Math.sqrt(3); // 128√3 ≈ 221.70
const WY = MM.straight; // 128
const BALLOON_CURVES = 10;
const MAX_EDGE_STRAIGHTS = 10;

export type WyeRootMode = 'bush' | 'chain';

export interface WyeSolution {
  pieces: PieceModel[];
  joints: Joint[];
  counts: Counts;
  total: number;
  fingerprint: string;
  check: LayoutCheck;
  /** Сколько трёхходовых развязок (по 3 стрелки). */
  wyes: number;
  /** Сколько разворотных петель. */
  balloons: number;
  /** Корень с тремя ветками или цепочка с одной веткой и петлёй. */
  mode: WyeRootMode;
  builds: number;
}

interface Wye {
  a: PortRef;
  b: PortRef;
  c: PortRef;
}

interface EdgePlan {
  /** Длина ребра в прямых 128 мм. */
  k: number;
  /** Позиция начала моста (8 слотов), либо −1. */
  bridgeAt: number;
  /** Тип каждого слота: прямая или переезд. Мост занимает 8 слотов. */
  slots: ('straight' | 'level')[];
}

interface TreeNode {
  children: TreeNode[];
  edges?: EdgePlan[];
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

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

/** Ставит трёхходовую развязку с началом A в (x, y) и поворотом h. */
function placeWye(
  b: LayoutBuilder,
  x: number,
  y: number,
  h: number,
): Wye {
  const bOffset = rotate(W, WY, h);
  const cOffset = rotate(W, -WY, h);
  const a = b.addAt('switch', x, y, h);
  const bb = b.addAt('switch', x + bOffset.x, y + bOffset.y, h + 240);
  const cc = b.addAt('switch', x + cOffset.x, y + cOffset.y, h + 120);
  b.connect({ piece: a.id, port: 'l' }, { piece: bb.id, port: 'r' });
  b.connect({ piece: a.id, port: 'r' }, { piece: cc.id, port: 'l' });
  b.connect({ piece: bb.id, port: 'l' }, { piece: cc.id, port: 'r' });
  return {
    a: { piece: a.id, port: 'stem' },
    b: { piece: bb.id, port: 'stem' },
    c: { piece: cc.id, port: 'stem' },
  };
}

/** Разворотная петля: B.stem → 10 правых кривых (300°) → C.stem. */
function addBalloon(b: LayoutBuilder, wye: Wye): void {
  let cur = wye.b;
  for (let i = 0; i < BALLOON_CURVES; i++) {
    const piece = b.add('curve', cur, 'b');
    cur = { piece: piece.id, port: 'a' };
  }
  b.connect(cur, wye.c);
}

/** Случайная композиция n на k частей. */
function composition(n: number, k: number, rng: () => number): number[] {
  const parts: number[] = [];
  let left = n;
  for (let i = 0; i < k - 1; i++) {
    const take = randInt(rng, 0, left);
    parts.push(take);
    left -= take;
  }
  parts.push(left);
  return parts;
}

/** Поддерево ровно с `internals` внутренними узлами. */
function makeSubtree(internals: number, rng: () => number): TreeNode {
  if (internals <= 0) return { children: [] };
  const splits = composition(internals - 1, 2, rng);
  return {
    children: [
      makeSubtree(splits[0], rng),
      makeSubtree(splits[1], rng),
    ],
  };
}

/** Назначает каждому ребру длину, переезды и, если есть, мост. */
function assignPlans(
  root: TreeNode,
  inv: Inventory,
  rng: () => number,
): EdgePlan[] | null {
  const plans: EdgePlan[] = [];
  const addPlans = (node: TreeNode) => {
    if (!node.children.length) return;
    node.edges = [];
    for (const child of node.children) {
      const plan: EdgePlan = {
        k: 0,
        bridgeAt: -1,
        slots: [],
      };
      node.edges.push(plan);
      plans.push(plan);
      addPlans(child);
    }
  };
  addPlans(root);
  if (!plans.length) return null;

  for (const plan of plans) {
    plan.k = randInt(rng, 2, MAX_EDGE_STRAIGHTS);
  }
  // Мост занимает 8 слотов, не расходуя прямые и переезды.
  const bridgeBudget = inv.bridge > 0 ? 8 : 0;
  const capacity = inv.straight + inv.level + bridgeBudget;
  let slots = plans.reduce((sum, p) => sum + p.k, 0);
  while (slots > capacity) {
    const growable = plans.filter((p) => p.k > 2);
    if (!growable.length) return null;
    const pick = growable[Math.floor(rng() * growable.length)];
    pick.k--;
    slots--;
  }

  if (inv.bridge > 0) {
    let candidates = plans.filter((p) => p.k >= 10);
    if (!candidates.length) {
      // Удлиняем одно ребро до 10, если позволяет бюджет.
      const sorted = [...plans].sort((a, b) => b.k - a.k);
      const edge = sorted[0];
      const need = 10 - edge.k;
      if (edge.k + need <= MAX_EDGE_STRAIGHTS && slots + need <= capacity) {
        edge.k = 10;
        slots += need;
        candidates = [edge];
      }
    }
    if (candidates.length) {
      const edge = candidates[Math.floor(rng() * candidates.length)];
      const span = edge.k - 8; // вариантов начала моста
      edge.bridgeAt = randInt(rng, 1, Math.max(1, span));
    }
  }

  // Переезды: не встык друг к другу и не вплотную к мосту.
  const levelSlots: { plan: EdgePlan; index: number }[] = [];
  for (const plan of plans) {
    for (let i = 0; i < plan.k; i++) {
      if (plan.bridgeAt >= 0 && i >= plan.bridgeAt && i < plan.bridgeAt + 8) {
        continue;
      }
      if (
        plan.bridgeAt >= 0 &&
        (i === plan.bridgeAt - 1 || i === plan.bridgeAt + 8)
      ) {
        continue;
      }
      levelSlots.push({ plan, index: i });
    }
  }
  // Перемешиваем и жадно расставляем, чтобы не было двух подряд.
  for (let i = levelSlots.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [levelSlots[i], levelSlots[j]] = [levelSlots[j], levelSlots[i]];
  }
  let levelsUsed = 0;
  const isLevel = new Map<EdgePlan, Set<number>>();
  for (const { plan, index } of levelSlots) {
    if (levelsUsed >= inv.level) break;
    const set = isLevel.get(plan) ?? new Set<number>();
    if (set.has(index - 1) || set.has(index + 1)) continue;
    set.add(index);
    isLevel.set(plan, set);
    levelsUsed++;
  }

  for (const plan of plans) {
    const set = isLevel.get(plan) ?? new Set<number>();
    plan.slots = Array.from({ length: plan.k }, (_, i) =>
      set.has(i) ? 'level' : 'straight',
    );
    // Мост занимает свои слоты; тип под ним не используется.
  }
  return plans;
}

/**
 * Собирает дерево развязок заданного размера. `wyes` — общее число
 * трёхходовых развязок (чётное, ≥ 4), `mode` — широкая крона или цепочка.
 * Возвращает null, если конфигурация не помещается или не проходит проверку.
 */
function buildAttempt(
  inv: Inventory,
  seed: number,
  wyes: number,
  mode: WyeRootMode,
): WyeSolution | null {
  if (wyes < 4 || wyes % 2 !== 0) return null;
  const leaves = wyes / 2 + 1;
  if (3 * wyes > inv.switch) return null;
  if (leaves * BALLOON_CURVES > inv.curve) return null;

  const rng = makeRng(seed);
  const root: TreeNode =
    mode === 'bush'
      ? {
          children: (() => {
            const split = composition((wyes - 4) / 2, 3, rng);
            return split.map((n) => makeSubtree(n, rng));
          })(),
        }
      : { children: [makeSubtree((wyes - 2) / 2, rng)] };

  const plans = assignPlans(root, inv, rng);
  if (!plans) return null;

  const b = new LayoutBuilder();
  const rootWye = placeWye(b, 0, 0, 0);
  const nodePorts = new Map<TreeNode, PortRef[]>();
  nodePorts.set(root, [rootWye.a, rootWye.b, rootWye.c]);

  const buildNode = (node: TreeNode) => {
    const ports = nodePorts.get(node);
    if (!ports) return;
    node.children.forEach((child, i) => {
      const plan = node.edges![i];
      const start = b.portPose(ports[i]);
      let cur = ports[i];
      for (let slot = 0; slot < plan.k; ) {
        if (plan.bridgeAt === slot) {
          const bridge = b.add('bridge', cur, 'a');
          cur = { piece: bridge.id, port: 'b' };
          slot += 8;
        } else {
          const piece = b.add(plan.slots[slot], cur, 'a');
          cur = { piece: piece.id, port: 'b' };
          slot++;
        }
      }
      const rad = (start.h * Math.PI) / 180;
      const end = {
        x: start.x + plan.k * MM.straight * Math.cos(rad),
        y: start.y + plan.k * MM.straight * Math.sin(rad),
        h: start.h,
      };
      const wye = placeWye(b, end.x, end.y, end.h);
      b.connect(cur, wye.a);
      nodePorts.set(child, [wye.b, wye.c]);
      if (!child.children.length) addBalloon(b, wye);
      else buildNode(child);
    });
  };

  buildNode(root);
  if (mode === 'chain') {
    // У цепочки корень отдаёт единственному ребёнку A.stem,
    // а два оставшихся стебля замыкаются петлёй.
    addBalloon(b, rootWye);
  }

  const check = checkLayout(b.pieces, b.joints, { piece: 0, entry: 'stem' });
  if (!check.ok) return null;
  if (hasCollisions(b.pieces, b.joints)) return null;
  const counts = countPieces(b.pieces);
  if (exceeds(counts, inv)) return null;

  return {
    pieces: b.pieces,
    joints: b.joints,
    counts,
    total: totalOf(counts),
    fingerprint: layoutFingerprint(b.pieces),
    check,
    wyes,
    balloons: leaves,
    mode,
    builds: 1,
  };
}

/**
 * Перебирает все допустимые размеры дерева (4, 6, 8 … развязок) и оба
 * режима корня: широкую крону и цепочку. Внутри каждого размера
 * перебираются разные seed'ы, поэтому возвращается меню заметно разных
 * форм, а не один максимальный вариант.
 */
export function solveWyeGraph(
  inv: Inventory,
  seed = 1,
  timeBudgetMs = 2500,
): WyeSolution[] {
  // N развязок: 3N стрелок и 10·(N/2 + 1) кривых.
  const maxBySwitches = Math.floor(inv.switch / 3);
  const maxByCurves = Math.floor(inv.curve / (BALLOON_CURVES / 2)) - 2;
  let maxN = Math.min(maxBySwitches, maxByCurves);
  if (maxN < 4) return [];
  if (maxN % 2 !== 0) maxN--;
  if (maxN < 4) return [];

  const deadline = Date.now() + timeBudgetMs;
  const out: WyeSolution[] = [];
  const seen = new Set<string>();
  const modes: WyeRootMode[] = ['bush', 'chain'];
  let builds = 0;

  for (let wyes = maxN; wyes >= 4; wyes -= 2) {
    for (const mode of modes) {
      for (let variant = 0; variant < 3; variant++) {
        if (Date.now() > deadline) return out;
        builds++;
        const solution = buildAttempt(
          inv,
          seed + wyes * 1009 + variant * 7919 + (mode === 'chain' ? 17 : 0),
          wyes,
          mode,
        );
        if (!solution) continue;
        if (seen.has(solution.fingerprint)) continue;
        seen.add(solution.fingerprint);
        out.push({ ...solution, builds });
      }
    }
  }
  return out;
}
