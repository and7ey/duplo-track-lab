import { pieceById, STANDARD_CATALOG, type PieceType } from './catalog';
import { Alg, normHeading } from './exact';
import {
  localToWorld,
  matingPose,
  rotateVector,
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
}

export type ReverseStatus = 'closed' | 'impossible' | 'unknown';

export interface ReverseResult {
  status: ReverseStatus;
  nodes: number;
  reason: string;
}

const CROSSING: PieceType = pieceById(STANDARD_CATALOG, 'crossing')!;
const W = Alg.sqrt3.mul(Alg.rat(128));

function poseKey(p: ExactPose): string {
  return `${p.x.toString()}|${p.y.toString()}|${p.z.toString()}|${p.h}`;
}

/** Дочерние стебли развязки после k прямых. */
export function growChildren(
  from: ExactPose,
  k: number,
): { b: ReversePort; c: ReversePort; runEnd: ExactPose } {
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
): ReversePort[] {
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
  const table = buildResourceReachTable(horizon);
  const memo = new Map<string, boolean>();
  const visiting = new Set<string>();
  let nodes = 0;
  let nextWye = 1;

  const budget = (inv: ReverseInventory): ReachCost => ({
    curve: inv.curve,
    straight: inv.straight,
  });

  const pairCosts = (
    a: ReversePort,
    b: ReversePort,
    inv: ReverseInventory,
  ): ReachCost[] => {
    const costs: ReachCost[] = [];
    if (matingPose(a.pose, b.pose)) costs.push({ curve: 0, straight: 0 });
    if (
      a.wye !== undefined &&
      a.wye === b.wye &&
      a.role !== b.role &&
      inv.curve >= 10
    ) {
      costs.push({ curve: 10, straight: 0 });
    }
    for (const c of pathCosts(table, a.pose, b.pose, budget(inv))) {
      if (c.curve === 0 && c.straight === 0) continue;
      costs.push(c);
    }
    const seen = new Set<string>();
    return costs.filter((c) => {
      const k = `${c.curve}|${c.straight}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };

  const search = (
    state: ReversePort[],
    inv: ReverseInventory,
    depth: number,
  ): ReverseStatus => {
    if (!state.length) return 'closed';
    if (depth > maxDepth) return 'impossible';
    if (++nodes > maxNodes || Date.now() > deadline) return 'unknown';
    const key = canonicalKey(state, inv);
    const known = memo.get(key);
    if (known !== undefined) return known ? 'closed' : 'impossible';
    if (visiting.has(key)) return 'impossible';
    visiting.add(key);

    // MCV: выбираем порт с наименьшим числом действий.
    let bestIndex = -1;
    let bestCount = Number.POSITIVE_INFINITY;
    for (let i = 0; i < state.length; i++) {
      let count = 0;
      for (let j = 0; j < state.length; j++) {
        if (i === j) continue;
        if (pairCosts(state[i], state[j], inv).length) count++;
      }
      if (inv.switch >= 3 && inv.straight >= 2) {
        count += Math.min(5, inv.straight - 1);
      }
      if (inv.crossing >= 1) {
        count += CROSSING.ports.filter((p) => p.kind !== 'sealed').length;
      }
      if (count < bestCount) {
        bestCount = count;
        bestIndex = i;
      }
    }
    if (bestIndex < 0 || bestCount === 0) {
      visiting.delete(key);
      memo.set(key, false);
      return 'impossible';
    }

    const port = state[bestIndex];
    const rest = state.filter((_, index) => index !== bestIndex);

    // 1. Пары: стык, петля, путь.
    for (let j = 0; j < rest.length; j++) {
      for (const cost of pairCosts(port, rest[j], inv)) {
        if (cost.curve > inv.curve || cost.straight > inv.straight) continue;
        const nextPorts = rest.filter((_, index) => index !== j);
        const result = search(
          nextPorts,
          {
            ...inv,
            curve: inv.curve - cost.curve,
            straight: inv.straight - cost.straight,
          },
          depth + 1,
        );
        if (result === 'closed') {
          visiting.delete(key);
          memo.set(key, true);
          return 'closed';
        }
        if (result === 'unknown') {
          visiting.delete(key);
          return 'unknown';
        }
      }
    }

    // 2. Вырастить развязку.
    if (inv.switch >= 3 && inv.straight >= 2) {
      for (let k = 2; k <= Math.min(6, inv.straight); k++) {
        const children = growChildren(port.pose, k);
        const wye = nextWye++;
        const nextPorts = [
          ...rest,
          { ...children.b, wye },
          { ...children.c, wye },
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
        if (result === 'closed') {
          visiting.delete(key);
          memo.set(key, true);
          return 'closed';
        }
        if (result === 'unknown') {
          visiting.delete(key);
          return 'unknown';
        }
      }
    }

    // 3. Поставить пересечение.
    if (inv.crossing >= 1) {
      for (const entry of CROSSING.ports) {
        if (entry.kind === 'sealed') continue;
        const children = crossingChildren(port.pose, entry.id);
        const result = search(
          [...rest, ...children],
          { ...inv, crossing: inv.crossing - 1 },
          depth + 1,
        );
        if (result === 'closed') {
          visiting.delete(key);
          memo.set(key, true);
          return 'closed';
        }
        if (result === 'unknown') {
          visiting.delete(key);
          return 'unknown';
        }
      }
    }

    visiting.delete(key);
    memo.set(key, false);
    return 'impossible';
  };

  const status = search(ports, inventory, 0);
  return {
    status,
    nodes,
    reason:
      status === 'closed'
        ? 'найдено полное замыкание'
        : status === 'impossible'
          ? 'все ходы перебраны, замыкания нет'
          : 'лимит узлов/времени',
  };
}
