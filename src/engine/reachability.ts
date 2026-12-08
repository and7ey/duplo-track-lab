import { Alg, normHeading } from './exact';
import { rotateVector, stepExact, type ExactPose } from './pose';

/**
 * Ограниченная таблица достижимости: все относительные позы, в которые
 * можно прийти последовательностью S/L/R не длиннее lookahead.
 * Это точная геометрия, но таблица игнорирует инвентарь и коллизии —
 * поэтому она используется как эвристика/отсечение только там, где
 * не осталось стрелок и пересечений.
 */
export function buildReachTable(lookahead = 6): Set<string> {
  const table = new Set<string>();
  const add = (p: ExactPose) => {
    table.add(
      `${p.x.toNumber().toFixed(3)}|${p.y.toNumber().toFixed(3)}|${p.h}`,
    );
  };
  const dfs = (depth: number, p: ExactPose) => {
    add(p);
    if (depth >= lookahead) return;
    for (const ch of ['S', 'L', 'R'] as const) {
      dfs(depth + 1, stepExact(p, ch));
    }
  };
  dfs(0, { x: Alg.zero, y: Alg.zero, z: Alg.zero, h: 0 });
  return table;
}

/** Ключ «из a в b»: сдвиг в системе a и относительный заголовок. */
export function relativeKey(a: ExactPose, b: ExactPose): string {
  const dx = b.x.sub(a.x);
  const dy = b.y.sub(a.y);
  const r = rotateVector(dx, dy, -a.h);
  const h = ((b.h - a.h) % 24 + 24) % 24;
  return `${r.x.toNumber().toFixed(3)}|${r.y.toNumber().toFixed(3)}|${h}`;
}

/** Совместимый ключ для целевого порта: путь входит в него с h+12. */
export function approachKey(a: ExactPose, b: ExactPose): string {
  const dx = b.x.sub(a.x);
  const dy = b.y.sub(a.y);
  const r = rotateVector(dx, dy, -a.h);
  const h = ((b.h + 12 - a.h) % 24 + 24) % 24;
  return `${r.x.toNumber().toFixed(3)}|${r.y.toNumber().toFixed(3)}|${h}`;
}

export interface ReachCost {
  /** Сколько кривых нужно на путь. */
  curve: number;
  /** Сколько прямых/переездов нужно на путь. */
  straight: number;
}

export type ResourceReachTable = Map<string, ReachCost[]>;

const RESOURCE_CACHE = new Map<number, ResourceReachTable>();

function poseKey(p: ExactPose): string {
  return `${p.x.toString()}|${p.y.toString()}|${p.h}`;
}

function dominates(a: ReachCost, b: ReachCost): boolean {
  return a.curve <= b.curve && a.straight <= b.straight;
}

/**
 * Таблица «сколько кривых и прямых нужно, чтобы прийти в относительную позу».
 * Строится один раз на горизонт: все последовательности S/L/R длиной до
 * maxSteps, с Pareto-минимумом по (кривые, прямые).
 *
 * Таблица не знает про инвентарь — бюджет подставляется при запросе.
 */
export function buildResourceReachTable(maxSteps = 10): ResourceReachTable {
  const cached = RESOURCE_CACHE.get(maxSteps);
  if (cached) return cached;
  const table: ResourceReachTable = new Map();
  let layer: { pose: ExactPose; cost: ReachCost }[] = [
    { pose: { x: Alg.zero, y: Alg.zero, z: Alg.zero, h: 0 }, cost: { curve: 0, straight: 0 } },
  ];
  const add = (p: ExactPose, cost: ReachCost) => {
    const k = poseKey(p);
    const list = table.get(k);
    if (!list) {
      table.set(k, [cost]);
      return;
    }
    if (list.some((c) => dominates(c, cost))) return;
    const kept = list.filter((c) => !dominates(cost, c));
    kept.push(cost);
    table.set(k, kept);
  };
  add(layer[0].pose, layer[0].cost);
  for (let depth = 0; depth < maxSteps; depth++) {
    const next: typeof layer = [];
    const seen = new Set<string>();
    for (const state of layer) {
      for (const ch of ['S', 'L', 'R'] as const) {
        const pose = stepExact(state.pose, ch);
        const cost = {
          curve: state.cost.curve + (ch === 'S' ? 0 : 1),
          straight: state.cost.straight + (ch === 'S' ? 1 : 0),
        };
        const k = `${poseKey(pose)}|${cost.curve}|${cost.straight}`;
        if (seen.has(k)) continue;
        seen.add(k);
        add(pose, cost);
        next.push({ pose, cost });
      }
    }
    layer = next;
  }
  RESOURCE_CACHE.set(maxSteps, table);
  return table;
}

/** Точный ключ подхода из a в b: b должен смотреть навстречу, h+12. */
export function exactApproachKey(a: ExactPose, b: ExactPose): string {
  const dx = b.x.sub(a.x);
  const dy = b.y.sub(a.y);
  const r = rotateVector(dx, dy, -a.h);
  const h = normHeading(b.h + 12 - a.h);
  return `${r.x.toString()}|${r.y.toString()}|${h}`;
}

/** Pareto-стоимости пути из a в b, укладывающиеся в бюджет. */
export function pathCosts(
  table: ResourceReachTable,
  a: ExactPose,
  b: ExactPose,
  budget: ReachCost,
): ReachCost[] {
  const list = table.get(exactApproachKey(a, b));
  if (!list) return [];
  return list.filter(
    (c) => c.curve <= budget.curve && c.straight <= budget.straight,
  );
}
