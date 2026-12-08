import { curveLateral, isClosedExact } from './pose';

export interface LoopEnumeration {
  /** Каноническая последовательность → исходная. */
  loops: Map<string, string>;
  /** Сколько последовательностей проверено. */
  states: number;
  ms: number;
}

const LATERAL = 256 - 128 * Math.sqrt(3);
const COS: number[] = [];
const SIN: number[] = [];
for (let i = 0; i < 24; i++) {
  COS[i] = Math.cos((i * Math.PI) / 12);
  SIN[i] = Math.sin((i * Math.PI) / 12);
}

interface FloatPose {
  x: number;
  y: number;
  h: number;
}

function stepFloat(p: FloatPose, ch: 'S' | 'L' | 'R'): FloatPose {
  const c = COS[p.h];
  const s = SIN[p.h];
  if (ch === 'S') {
    return { x: p.x + 128 * c, y: p.y + 128 * s, h: p.h };
  }
  const y = ch === 'L' ? LATERAL : -LATERAL;
  return {
    x: p.x + 128 * c - y * s,
    y: p.y + 128 * s + y * c,
    h: (p.h + (ch === 'L' ? 2 : -2) + 24) % 24,
  };
}

/** Канонический вид с точностью до старта, поворота и отражения. */
export function canonicalSequence(seq: string): string {
  const variants: string[] = [];
  const n = seq.length;
  for (let i = 0; i < n; i++) {
    variants.push(seq.slice(i) + seq.slice(0, i));
  }
  const mirror = [...seq]
    .reverse()
    .map((ch) => (ch === 'L' ? 'R' : ch === 'R' ? 'L' : 'S'))
    .join('');
  for (let i = 0; i < n; i++) {
    variants.push(mirror.slice(i) + mirror.slice(0, i));
  }
  return variants.sort()[0];
}

/**
 * Перебор простых замкнутых петель S/L/R.
 *
 * Поиск идёт по float-позе (быстро), а замыкание проверяется точной
 * арифметикой ℚ(√2,√3): кандидат обязан дать ровно x=y=z=0 и h=0.
 * Старт с S или L достаточен: чисто правая петля является отражением
 * левой и попадает в канонический вид.
 */
export function enumerateLoops(
  maxPieces: number,
  options: { onLoop?: (seq: string) => void } = {},
): LoopEnumeration {
  const t0 = performance.now();
  const loops = new Map<string, string>();
  let states = 0;
  const path: string[] = [];

  const dfs = (depth: number, p: FloatPose) => {
    if (depth > 0) {
      const hh = ((p.h % 24) + 24) % 24;
      if (Math.hypot(p.x, p.y) < 0.5 && hh === 0) {
        const seq = path.join('');
        if (isClosedExact(seq)) {
          const key = canonicalSequence(seq);
          if (!loops.has(key)) {
            loops.set(key, seq);
            options.onLoop?.(seq);
          }
        }
      }
    }
    if (depth === maxPieces) {
      states++;
      return;
    }
    for (const ch of ['S', 'L', 'R'] as const) {
      if (depth === 0 && ch === 'R') continue;
      path.push(ch);
      dfs(depth + 1, stepFloat(p, ch));
      path.pop();
    }
  };

  dfs(0, { x: 0, y: 0, h: 0 });
  return { loops, states, ms: performance.now() - t0 };
}

/** Все замкнутые последовательности библиотеки, проверенные точно. */
export function verifySequencesExactly(sequences: string[]): {
  closed: string[];
  open: string[];
} {
  const closed: string[] = [];
  const open: string[] = [];
  for (const seq of sequences) {
    (isClosedExact(seq) ? closed : open).push(seq);
  }
  return { closed, open };
}

export { curveLateral };
