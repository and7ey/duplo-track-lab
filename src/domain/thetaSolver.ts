import { LayoutBuilder } from './builder';
import { aStarPath, type Step } from './astar';
import { localPaths, toWorld, type Pose } from './geometry';
import {
  checkLayout,
  hasCollisions,
  layoutFingerprint,
  type LayoutCheck,
} from './verify';
import type { Counts, Inventory, Joint, PieceModel, PortRef } from './types';

export interface ThetaSolution {
  pieces: PieceModel[];
  joints: Joint[];
  counts: Counts;
  total: number;
  /** Сколько прямых в общем центральном участке. */
  span: number;
  fingerprint: string;
  check: LayoutCheck;
}

const CELL = 64;
const key = (x: number, y: number) =>
  `${Math.round(x / CELL)}:${Math.round(y / CELL)}`;

/** Занятые клетки; вокруг стыкуемых портов делаем окно, иначе путь не выйдет. */
function occupancy(
  b: LayoutBuilder,
  ignore: Pose[],
): Set<string> {
  const set = new Set<string>();
  const near = (c: string) => {
    const [x, y] = c.split(':').map(Number);
    return ignore.some(
      (p) =>
        Math.abs(x - Math.round(p.x / CELL)) <= 3 &&
        Math.abs(y - Math.round(p.y / CELL)) <= 3,
    );
  };
  for (const piece of b.pieces) {
    for (const path of localPaths(piece.kind, piece.bridgeSpan)) {
      for (const pt of path.points) {
        const p = toWorld(piece, pt);
        const c = key(p.x, p.y);
        if (!near(c)) set.add(c);
      }
    }
  }
  return set;
}

function addPath(
  b: LayoutBuilder,
  attach: PortRef,
  path: Step[],
): PortRef {
  let cur = attach;
  for (const step of path) {
    if (step === 'S') {
      const piece = b.add('straight', cur, 'a');
      cur = { piece: piece.id, port: 'b' };
    } else {
      const piece = b.add('curve', cur, step === 'R' ? 'b' : 'a');
      cur = { piece: piece.id, port: step === 'R' ? 'a' : 'b' };
    }
  }
  return cur;
}

function countPieces(pieces: PieceModel[]): Counts {
  const counts: Counts = {
    straight: 0,
    curve: 0,
    switch: 0,
    level: 0,
    crossing: 0,
    bridge: 0,
  };
  for (const piece of pieces) counts[piece.kind] += 1;
  return counts;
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

/**
 * «Тета»: два круга соединяет общий прямой участок между двумя стрелками.
 * Стрелки стоят на концах общего участка; плечи одной стрелки уходят в
 * разные круги. Поезд может пройти общий участок в обе стороны — всё зависит
 * от того, с какого круга он пришёл.
 */
function buildTheta(
  inv: Inventory,
  span: number,
  deadline: number,
): ThetaSolution | null {
  if (span < 1 || inv.switch < 2 || inv.straight < span) return null;

  const b = new LayoutBuilder();
  const a = b.add('switch', null, 'stem');
  let cursor: PortRef = { piece: a.id, port: 'stem' };
  for (let i = 0; i < span; i++) {
    const piece = b.add('straight', cursor, 'a');
    cursor = { piece: piece.id, port: 'b' };
  }
  const c = b.add('switch', cursor, 'stem');

  // Плечи соединяем накрест: левое плечо A — с правым B и наоборот.
  // Так получаются два разных круга над и под общим участком.
  const pairs: [PortRef, PortRef][] = [
    [{ piece: a.id, port: 'l' }, { piece: c.id, port: 'r' }],
    [{ piece: a.id, port: 'r' }, { piece: c.id, port: 'l' }],
  ];
  for (const [from, to] of pairs) {
    if (Date.now() > deadline) return null;
    const pa = b.portPose(from);
    const pb = b.portPose(to);
    const path = aStarPath({
      start: pa,
      target: pb,
      blocked: occupancy(b, [pa, pb]),
      maxCurves: inv.curve,
      maxStraights: Math.max(0, inv.straight - span),
      slop: 8,
      nodeLimit: 300000,
      deadline,
    });
    if (!path) return null;
    const end = addPath(b, from, path);
    try {
      b.connect(end, to, true, 8);
    } catch {
      return null;
    }
    if (hasCollisions(b.pieces, b.joints)) return null;
  }

  const counts = countPieces(b.pieces);
  if (
    counts.curve > inv.curve ||
    counts.straight > inv.straight ||
    counts.switch > inv.switch
  ) {
    return null;
  }
  const check = checkLayout(b.pieces, b.joints, {
    piece: a.id,
    entry: 'stem',
  });
  if (!check.ok) return null;
  return {
    pieces: b.pieces,
    joints: b.joints,
    counts,
    total: totalOf(counts),
    span,
    fingerprint: layoutFingerprint(b.pieces),
    check,
  };
}

/**
 * Возвращает несколько вариантов «теты» с разной длиной общего участка.
 * Генератор сам решит, какой из них ближе к цели и инвентарю.
 */
export function solveTheta(
  inv: Inventory,
  timeBudgetMs = 2000,
): ThetaSolution[] {
  if (inv.switch < 2 || inv.curve < 20 || inv.straight < 3) return [];
  const deadline = Date.now() + timeBudgetMs;
  // Для теты нужно ~3 общих прямых на каждый шаг: сам общий участок и
  // по одной вставке в каждый круг. Больше 8 шагов A* уже не находит.
  const maxSpan = Math.min(8, Math.floor(inv.straight / 3));
  const out: ThetaSolution[] = [];
  for (let span = maxSpan; span >= 1; span--) {
    if (Date.now() > deadline) break;
    const solution = buildTheta(inv, span, deadline);
    if (solution) out.push(solution);
  }
  return out;
}
