import { pieceById, STANDARD_CATALOG, type PieceType } from './catalog';
import { Alg, normHeading } from './exact';
import {
  localToWorld,
  matingPose,
  rotateVector,
  stepExact,
  type ExactPose,
} from './pose';
import {
  buildResourceReachTable,
  pathCosts,
  type ReachCost,
} from './reachability';

/** Инвентарь для обратного решателя: прямые и переезды объединены. */
export interface ReverseInventory {
  switch: number;
  curve: number;
  /** Прямые + переезды: геометрически взаимозаменяемы. */
  straight: number;
  crossing: number;
}

export interface ReversePort {
  /** Стабильный id для восстановления плана. */
  id: number;
  pose: ExactPose;
  /** Метка развязки: нужна, чтобы отличать петлю b↔c от обычного пути. */
  wye?: number;
  role?: 'b' | 'c';
}

export interface ReverseOptions {
  maxNodes?: number;
  timeMs?: number;
  /** Горизонт путей S/L/R. */
  horizon?: number;
  /** Предохранитель от слишком глубокой рекурсии. */
  maxDepth?: number;
  /** Собрать план действий, а не только ответ. */
  wantPlan?: boolean;
  /** Сид randomization порядка действий. */
  seed?: number;
  /** Минимум израсходованных стрелок: отсекает слишком маленькие замыкания. */
  minSwitches?: number;
}

export type ReverseAction =
  | { kind: 'join'; a: number; b: number }
  | { kind: 'balloon'; a: number; b: number }
  | {
      kind: 'path';
      a: number;
      b: number;
      seq: ('S' | 'L' | 'R')[];
      curve: number;
      straight: number;
    }
  | { kind: 'grow'; a: number; k: number; childB: number; childC: number }
  | { kind: 'cross'; a: number; entry: string; children: number[] };

export type ReverseStatus = 'closed' | 'impossible' | 'unknown';

export interface ReverseResult {
  status: ReverseStatus;
  nodes: number;
  reason: string;
  plan?: ReverseAction[];
}

const CROSSING: PieceType = pieceById(STANDARD_CATALOG, 'crossing')!;
const W = Alg.sqrt3.mul(Alg.rat(128));

function poseKey(p: ExactPose): string {
  return `${p.x.toString()}|${p.y.toString()}|${p.z.toString()}|${p.h}`;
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

/** Дочерние стебли развязки после k прямых. */
export function growChildren(
  from: ExactPose,
  k: number,
): { b: Omit<ReversePort, 'id'>; c: Omit<ReversePort, 'id'>; runEnd: ExactPose } {
  const forward = rotateVector(Alg.rat(128 * k), Alg.zero, from.h);
  const runEnd = {
    x: from.x.add(forward.x),
    y: from.y.add(forward.y),
    z: from.z,
    h: from.h,
  };
  const bp = rotateVector(W, Alg.rat(128), runEnd.h);
  const cp = rotateVector(W, Alg.rat(-128), runEnd.h);
  return {
    runEnd,
    b: {
      pose: {
        x: runEnd.x.add(bp.x),
        y: runEnd.y.add(bp.y),
        z: runEnd.z,
        h: normHeading(runEnd.h + 4),
      },
      role: 'b',
    },
    c: {
      pose: {
        x: runEnd.x.add(cp.x),
        y: runEnd.y.add(cp.y),
        z: runEnd.z,
        h: normHeading(runEnd.h + 20),
      },
      role: 'c',
    },
  };
}

/** Новые порты после установки пересечения в entry. */
export function crossingChildren(
  from: ExactPose,
  entryId: string,
): Omit<ReversePort, 'id'>[] {
  const entry = CROSSING.ports.find((p) => p.id === entryId)!;
  const heading = normHeading(from.h + 12 - entry.h);
  const r = rotateVector(entry.x, entry.y, heading);
  const base = {
    x: from.x.sub(r.x),
    y: from.y.sub(r.y),
    z: from.z.sub(entry.z),
    h: heading,
  };
  return CROSSING.ports
    .filter((p) => p.id !== entryId && p.kind !== 'sealed')
    .map((p) => ({ pose: localToWorld(base, p) }));
}

function canonicalKey(
  ports: ReversePort[],
  inv: ReverseInventory,
): string {
  const sorted = ports
    .map((p) => ({
      pose: poseKey(p.pose),
      wye: p.wye,
      role: p.role,
    }))
    .sort((a, b) => a.pose.localeCompare(b.pose));
  const wyeMap = new Map<number, string>();
  let next = 0;
  const parts = sorted.map((p) => {
    let tag = '-';
    if (p.wye !== undefined) {
      let label = wyeMap.get(p.wye);
      if (!label) {
        label = `w${next++}`;
        wyeMap.set(p.wye, label);
      }
      tag = `${label}${p.role ?? ''}`;
    }
    return `${p.pose}|${tag}`;
  });
  return `${parts.join(';')}|${inv.switch}|${inv.curve}|${inv.straight}|${inv.crossing}`;
}

/** Найти конкретную последовательность S/L/R, укладывающуюся в cost. */
export function findPathSeq(
  from: ExactPose,
  to: ExactPose,
  budget: ReachCost,
  horizon: number,
  table: ReturnType<typeof buildResourceReachTable>,
): { seq: ('S' | 'L' | 'R')[]; curve: number; straight: number } | null {
  interface Node {
    pose: ExactPose;
    seq: ('S' | 'L' | 'R')[];
    curve: number;
    straight: number;
  }
  const queue: Node[] = [{ pose: from, seq: [], curve: 0, straight: 0 }];
  const seen = new Map<string, ReachCost[]>();
  seen.set(poseKey(from), [{ curve: 0, straight: 0 }]);
  for (let head = 0; head < queue.length; head++) {
    const node = queue[head];
    if (node.seq.length > 0 && matingPose(node.pose, to)) {
      return { seq: node.seq, curve: node.curve, straight: node.straight };
    }
    if (node.seq.length >= horizon) continue;
    for (const ch of ['S', 'L', 'R'] as const) {
      const cost = {
        curve: node.curve + (ch === 'S' ? 0 : 1),
        straight: node.straight + (ch === 'S' ? 1 : 0),
      };
      if (cost.curve > budget.curve || cost.straight > budget.straight) {
        continue;
      }
      const pose = stepExact(node.pose, ch);
      const known = seen.get(poseKey(pose)) ?? [];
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
      seen.set(poseKey(pose), kept);
      const remaining = {
        curve: budget.curve - cost.curve,
        straight: budget.straight - cost.straight,
      };
      if (!pathCosts(table, pose, to, remaining).length) continue;
      queue.push({ pose, seq: [...node.seq, ch], curve: cost.curve, straight: cost.straight });
    }
  }
  return null;
}

interface PairOption {
  kind: 'join' | 'balloon' | 'path';
  cost: ReachCost;
  start?: number;
  end?: number;
  seq?: ('S' | 'L' | 'R')[];
}

/**
 * Полный обратный решатель замыкания по развязкам.
 *
 * Состояние — набор открытых портов и остаток инвентаря. Ходы:
 *  - закрыть пару точным стыком, петлёй b↔c или путём S/L/R;
 *  - вырастить развязку (3 стрелки + k прямых), заменив порт двумя стеблями;
 *  - поставить пересечение (1 crossing), заменив порт тремя портами.
 *
 * Это полный перебор действий forward-DFS, но в терминах обязательств
 * «что осталось закрыть». Коллизии и конкретные места деталей здесь
 * игнорируются, поэтому ответ `impossible` звуковой: настоящий DFS с
 * коллизиями тоже не сможет закрыться. Ответ `closed` — необходимое
 * условие, а не гарантия отсутствия коллизий.
 */
export function reverseClosureFeasible(
  ports: ReversePort[],
  inventory: ReverseInventory,
  options: ReverseOptions = {},
): ReverseResult {
  const maxNodes = options.maxNodes ?? 20000;
  const deadline = Date.now() + (options.timeMs ?? 300);
  const horizon = options.horizon ?? 10;
  const maxDepth = options.maxDepth ?? 60;
  const wantPlan = options.wantPlan === true;
  const initialSwitch = inventory.switch;
  const rng = makeRng(options.seed ?? 1);
  const table = buildResourceReachTable(horizon);
  const memo = new Map<string, boolean>();
  const visiting = new Set<string>();
  let nodes = 0;
  let nextWye = 1;
  let nextPortId =
    ports.reduce((max, p) => Math.max(max, p.id), -1) + 1;

  const budget = (inv: ReverseInventory): ReachCost => ({
    curve: inv.curve,
    straight: inv.straight,
  });

  const pairOptions = (
    a: ReversePort,
    b: ReversePort,
    inv: ReverseInventory,
  ): PairOption[] => {
    const out: PairOption[] = [];
    if (matingPose(a.pose, b.pose)) {
      out.push({ kind: 'join', cost: { curve: 0, straight: 0 } });
    }
    if (
      a.wye !== undefined &&
      a.wye === b.wye &&
      a.role !== b.role &&
      inv.curve >= 10
    ) {
      const start = a.role === 'b' ? a.id : b.id;
      const end = a.role === 'b' ? b.id : a.id;
      out.push({ kind: 'balloon', cost: { curve: 10, straight: 0 }, start, end });
    }
    const seen = new Set<string>();
    for (const c of pathCosts(table, a.pose, b.pose, budget(inv))) {
      if (c.curve === 0 && c.straight === 0) continue;
      const k = `${c.curve}|${c.straight}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const found = findPathSeq(a.pose, b.pose, c, horizon, table);
      if (!found) continue;
      out.push({
        kind: 'path',
        cost: c,
        start: a.id,
        end: b.id,
        seq: found.seq,
      });
    }
    return out;
  };

  const search = (
    state: ReversePort[],
    inv: ReverseInventory,
    depth: number,
  ): { status: ReverseStatus; plan: ReverseAction[] } => {
    if (!state.length) {
      if (
        options.minSwitches !== undefined &&
        initialSwitch - inv.switch < options.minSwitches
      ) {
        return { status: 'impossible', plan: [] };
      }
      return { status: 'closed', plan: [] };
    }
    if (depth > maxDepth) return { status: 'impossible', plan: [] };
    if (++nodes > maxNodes || Date.now() > deadline) {
      return { status: 'unknown', plan: [] };
    }
    const key = canonicalKey(state, inv);
    const known = memo.get(key);
    if (known !== undefined) {
      if (!known) return { status: 'impossible', plan: [] };
      if (!wantPlan) return { status: 'closed', plan: [] };
    }
    if (visiting.has(key)) return { status: 'impossible', plan: [] };
    visiting.add(key);

    // MCV: выбираем порт с наименьшим числом действий.
    let bestIndex = -1;
    let bestCount = Number.POSITIVE_INFINITY;
    for (let i = 0; i < state.length; i++) {
      let count = 0;
      for (let j = 0; j < state.length; j++) {
        if (i === j) continue;
        if (pairOptions(state[i], state[j], inv).length) count++;
      }
      if (inv.switch >= 3 && inv.straight >= 2) {
        count += Math.min(5, inv.straight - 1);
      }
      if (inv.crossing >= 1) {
        count += CROSSING.ports.filter((p) => p.kind !== 'sealed').length;
      }
      if (count < bestCount || (count === bestCount && rng() < 0.5)) {
        bestCount = count;
        bestIndex = i;
      }
    }
    if (bestIndex < 0 || bestCount === 0) {
      visiting.delete(key);
      memo.set(key, false);
      return { status: 'impossible', plan: [] };
    }

    const port = state[bestIndex];
    const rest = state.filter((_, index) => index !== bestIndex);

    // 1. Пары: стык, петля, путь.
    const pairChoices: { j: number; opt: PairOption }[] = [];
    for (let j = 0; j < rest.length; j++) {
      for (const opt of pairOptions(port, rest[j], inv)) {
        if (
          opt.cost.curve <= inv.curve &&
          opt.cost.straight <= inv.straight
        ) {
          pairChoices.push({ j, opt });
        }
      }
    }
    shuffle(pairChoices, rng);
    for (const { j, opt } of pairChoices) {
      {
        const nextPorts = rest.filter((_, index) => index !== j);
        const result = search(
          nextPorts,
          {
            ...inv,
            curve: inv.curve - opt.cost.curve,
            straight: inv.straight - opt.cost.straight,
          },
          depth + 1,
        );
        if (result.status === 'closed') {
          visiting.delete(key);
          if (!wantPlan) memo.set(key, true);
          const action: ReverseAction =
            opt.kind === 'join'
              ? { kind: 'join', a: port.id, b: rest[j].id }
              : opt.kind === 'balloon'
                ? { kind: 'balloon', a: opt.start!, b: opt.end! }
                : {
                    kind: 'path',
                    a: port.id,
                    b: rest[j].id,
                    seq: opt.seq!,
                    curve: opt.cost.curve,
                    straight: opt.cost.straight,
                  };
          return { status: 'closed', plan: [action, ...result.plan] };
        }
        if (result.status === 'unknown') {
          visiting.delete(key);
          return result;
        }
      }
    }

    // 2. Вырастить развязку.
    if (inv.switch >= 3 && inv.straight >= 2) {
      const runLengths = shuffle(
        Array.from(
          { length: Math.max(0, Math.min(6, inv.straight) - 1) },
          (_, index) => index + 2,
        ),
        rng,
      );
      for (const k of runLengths) {
        const children = growChildren(port.pose, k);
        const wye = nextWye++;
        const childB = nextPortId++;
        const childC = nextPortId++;
        const nextPorts = [
          ...rest,
          { ...children.b, id: childB, wye },
          { ...children.c, id: childC, wye },
        ];
        const result = search(
          nextPorts,
          {
            ...inv,
            switch: inv.switch - 3,
            straight: inv.straight - k,
          },
          depth + 1,
        );
        if (result.status === 'closed') {
          visiting.delete(key);
          if (!wantPlan) memo.set(key, true);
          return {
            status: 'closed',
            plan: [
              { kind: 'grow', a: port.id, k, childB, childC },
              ...result.plan,
            ],
          };
        }
        if (result.status === 'unknown') {
          visiting.delete(key);
          return result;
        }
      }
    }

    // 3. Поставить пересечение.
    if (inv.crossing >= 1) {
      for (const entry of shuffle(
        CROSSING.ports.filter((p) => p.kind !== 'sealed'),
        rng,
      )) {
        const children = crossingChildren(port.pose, entry.id);
        const childIds = children.map(() => nextPortId++);
        const result = search(
          [
            ...rest,
            ...children.map((child, index) => ({
              ...child,
              id: childIds[index],
            })),
          ],
          { ...inv, crossing: inv.crossing - 1 },
          depth + 1,
        );
        if (result.status === 'closed') {
          visiting.delete(key);
          if (!wantPlan) memo.set(key, true);
          return {
            status: 'closed',
            plan: [
              {
                kind: 'cross',
                a: port.id,
                entry: entry.id,
                children: childIds,
              },
              ...result.plan,
            ],
          };
        }
        if (result.status === 'unknown') {
          visiting.delete(key);
          return result;
        }
      }
    }

    visiting.delete(key);
    memo.set(key, false);
    return { status: 'impossible', plan: [] };
  };

  const result = search(ports, inventory, 0);
  return {
    status: result.status,
    nodes,
    reason:
      result.status === 'closed'
        ? 'найдено полное замыкание'
        : result.status === 'impossible'
          ? 'все ходы перебраны, замыкания нет'
          : 'лимит узлов/времени',
    ...(wantPlan && result.plan.length ? { plan: result.plan } : {}),
  };
}
