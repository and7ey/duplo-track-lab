import { LayoutBuilder, countPieces } from './builder';
import { MM, rotate, type Pose } from './geometry';
import {
  checkLayout,
  hasCollisions,
  layoutFingerprint,
} from './verify';
import type { Counts, Inventory, PieceModel, PortRef } from './types';
import type { WyeSolution } from './wyeTree';
import type { Step } from './astar';

/**
 * Общий графовый движок: K4 из четырёх трёхходовых развязок.
 *
 * Это уже не дерево и не кольцо: четыре развязки, каждая соединена с
 * остальными тремя. Вето дерева — 3 ребра, плюс три хорды между детьми.
 * Хорды проложены A* (поиск путей между открытыми портами), а готовые
 * последовательности шагов зафиксированы, чтобы генерация была быстрой
 * и детерминированной.
 *
 *   root
 *   ├── A ── B
 *   ├── B ── C
 *   └── C ── A
 *
 * 12 стрелок, 18–48 кривых, до 3 мостов, до 6 переездов.
 */

const W = MM.straight * Math.sqrt(3);

interface K4Variant {
  /** Длина ребра от корня до ребёнка в прямых. */
  k: number;
  /** Битовая маска: на каких рёбрах стоит мост (8 прямых). */
  bridgeMask: number;
  /** Готовые пути A* для трёх хорд: A.B–C.C, A.C–B.B, B.C–C.B. */
  chords: string[];
}

/**
 * Проверенные конфигурации. Пути получены A* на точной геометрии
 * (slop 8 мм, clearance 60 мм) и проверены checkLayout.
 */
const VARIANTS: K4Variant[] = [
  {
    k: 2,
    bridgeMask: 0,
    chords: ['LLSSLLSSLL', 'RRSSRRSSRR', 'RRSSRRSSRR'],
  },
  {
    k: 3,
    bridgeMask: 0,
    chords: ['LLSSSSLLSSLLS', 'RRSSSSRRSSRRS', 'RRSSSRRSSSRR'],
  },
  {
    k: 6,
    bridgeMask: 0,
    chords: [
      'LLSRLLRSLLSSRLLRLL',
      'RRLRRLSSRRSLRSRLRR',
      'RRLRRLSSRRSLRRLSRR',
    ],
  },
  {
    k: 8,
    bridgeMask: 0,
    chords: [
      'LLLLRLRLRRLRSLSSSLLL',
      'RRRRLRLRLSSLRLSRSRRR',
      'RRRRLRLSLRSLRLRSRSRR',
    ],
  },
  {
    k: 8,
    bridgeMask: 1,
    chords: [
      'LLLLRLSRRLSRLSRLSLLL',
      'RRRRLRLRLSSLRLSRSRRR',
      'RRRRLRLSLRSLRLRSRSRR',
    ],
  },
  {
    k: 8,
    bridgeMask: 3,
    chords: [
      'LLLLRLSRRLSRLSRLSLLL',
      'RRRRLSLRSSSSSSLRRSRR',
      'RRRRLRLSLRSLRLRSRSRR',
    ],
  },
];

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

function placeWye(
  b: LayoutBuilder,
  x: number,
  y: number,
  h: number,
): PortRef[] {
  const bp = rotate(W, MM.straight, h);
  const cp = rotate(W, -MM.straight, h);
  const a = b.addAt('switch', x, y, h);
  const bb = b.addAt('switch', x + bp.x, y + bp.y, h + 240);
  const cc = b.addAt('switch', x + cp.x, y + cp.y, h + 120);
  b.connect({ piece: a.id, port: 'l' }, { piece: bb.id, port: 'r' });
  b.connect({ piece: a.id, port: 'r' }, { piece: cc.id, port: 'l' });
  b.connect({ piece: bb.id, port: 'l' }, { piece: cc.id, port: 'r' });
  return [
    { piece: a.id, port: 'stem' },
    { piece: bb.id, port: 'stem' },
    { piece: cc.id, port: 'stem' },
  ];
}

function addChords(
  b: LayoutBuilder,
  start: PortRef,
  steps: string,
): PortRef {
  let cur = start;
  for (const ch of steps) {
    if (ch === 'S') {
      const p = b.add('straight', cur, 'a');
      cur = { piece: p.id, port: 'b' };
    } else {
      const entry = ch === 'R' ? 'b' : 'a';
      const p = b.add('curve', cur, entry);
      cur = { piece: p.id, port: ch === 'R' ? 'a' : 'b' };
    }
  }
  return cur;
}

function applyLevels(
  b: LayoutBuilder,
  inv: Inventory,
  rng: () => number,
): void {
  if (inv.level <= 0) return;
  const straight = b.pieces.filter((p) => p.kind === 'straight');
  for (let i = straight.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [straight[i], straight[j]] = [straight[j], straight[i]];
  }
  let used = 0;
  for (const piece of straight) {
    if (used >= inv.level) break;
    if (piece.kind !== 'straight') continue;
    const neighborIsLevel = b.joints.some(
      (j) =>
        (j.a.piece === piece.id || j.b.piece === piece.id) &&
        (b.pieces[j.a.piece]?.kind === 'level' ||
          b.pieces[j.b.piece]?.kind === 'level'),
    );
    if (neighborIsLevel) continue;
    piece.kind = 'level';
    used++;
  }
}

function countsOf(pieces: PieceModel[]): Counts {
  return countPieces(pieces);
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

function buildK4(
  inv: Inventory,
  variant: K4Variant,
  seed: number,
): WyeSolution | null {
  if (3 * variant.k > inv.straight + inv.level) return null;
  const bridgeCount = [0, 1, 2, 3].filter(
    (i) => (variant.bridgeMask >> i) & 1,
  ).length;
  if (bridgeCount > inv.bridge) return null;
  const rng = makeRng(seed);
  const b = new LayoutBuilder();
  const root = placeWye(b, 0, 0, 0);
  const children: PortRef[][] = [];

  for (let s = 0; s < 3; s++) {
    const start = b.portPose(root[s]);
    let cur = root[s];
    let slot = 0;
    while (slot < variant.k) {
      if ((variant.bridgeMask >> s) & 1 && slot === 0) {
        const bridge = b.add('bridge', cur, 'a');
        cur = { piece: bridge.id, port: 'b' };
        slot += 8;
      } else {
        const piece = b.add('straight', cur, 'a');
        cur = { piece: piece.id, port: 'b' };
        slot++;
      }
    }
    const end: Pose = {
      x:
        start.x +
        variant.k * MM.straight * Math.cos((start.h * Math.PI) / 180),
      y:
        start.y +
        variant.k * MM.straight * Math.sin((start.h * Math.PI) / 180),
      h: start.h,
    };
    const wye = placeWye(b, end.x, end.y, end.h);
    b.connect(cur, wye[0]);
    children.push(wye);
  }

  const free = [
    children[0][1],
    children[0][2],
    children[1][1],
    children[1][2],
    children[2][1],
    children[2][2],
  ];
  const pairs: [number, number][] = [
    [0, 5],
    [1, 2],
    [3, 4],
  ];
  for (let i = 0; i < pairs.length; i++) {
    const [a, z] = pairs[i];
    const cur = addChords(b, free[a], variant.chords[i]);
    b.connect(cur, free[z], true, 8);
  }

  applyLevels(b, inv, rng);
  const check = checkLayout(b.pieces, b.joints, { piece: 0, entry: 'stem' });
  if (!check.ok) return null;
  if (hasCollisions(b.pieces, b.joints)) return null;
  const counts = countsOf(b.pieces);
  if (exceeds(counts, inv)) return null;

  return {
    pieces: b.pieces,
    joints: b.joints,
    counts,
    total: totalOf(counts),
    fingerprint: layoutFingerprint(b.pieces),
    check,
    wyes: 4,
    balloons: 0,
    mode: `k4${bridgeCount ? `-${bridgeCount}b` : ''}`,
    builds: 1,
  };
}

/** Подбирает несколько K4-сетей под инвентарь. */
export function solveGeneralGraph(
  inv: Inventory,
  seed = 1,
  timeBudgetMs = 2500,
): WyeSolution[] {
  if (inv.switch < 12 || inv.curve < 18) return [];
  const deadline = Date.now() + timeBudgetMs;
  const out: WyeSolution[] = [];
  const seen = new Set<string>();
  const order = VARIANTS.map((_, i) => i);
  const rng = makeRng(seed);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (const index of order) {
    if (Date.now() > deadline) break;
    const variant = VARIANTS[index];
    const solution = buildK4(inv, variant, seed + index * 7919);
    if (!solution) continue;
    if (seen.has(solution.fingerprint)) continue;
    seen.add(solution.fingerprint);
    out.push(solution);
    if (out.length >= 2) break;
  }
  return out;
}

/** Экспорт шагов только для тестов/диагностики. */
export const K4_STEP_LIBRARY: readonly string[][] = VARIANTS.map(
  (v) => v.chords,
);
export const K4_VARIANT_COUNT = VARIANTS.length;
export type { Step };
