import { Alg } from './exact';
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
