import { LayoutBuilder } from './builder';
import {
  checkLayout,
  hasCollisions,
  layoutBBox,
  layoutFingerprint,
  type LayoutCheck,
} from './verify';
import { rotatePieces } from './transform';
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

/**
 * Проверенные последовательности для теты: два плеча A→B для каждой
 * длины общего участка. Это не случайная топология, а параметрическое
 * семейство: L/R — кривые, S — прямая. Мост имеет ту же длину, что 8 прямых,
 * поэтому для него используется набор span=8.
 */
const THETA_SEQUENCES: Record<number, [string, string]> = {
  1: ['LLLLLSLLLLL', 'RRRRRSRRRRR'],
  2: ['LLLLLSSLLLLL', 'RRRRRSSRRRRR'],
  3: ['LLLLLSSSLLLLL', 'RRRRRSSSRRRRR'],
  4: ['LLLLLLRRLLLLLL', 'RRRRRLRRLRRRRR'],
  5: ['LLLLLLRSRLLLLLL', 'RRRRRSLRRLRRRRR'],
  6: ['LLLLLLRSRLSLLLLL', 'RRRRRRLSSLRRRRRR'],
  7: ['LLLLLLRSRLSSLLLLL', 'RRRRRSLRRLSSRRRRR'],
  8: ['LLLLLSSLRRLSSLLLLL', 'RRRRRSLRSSSRLRRRRR'],
};

function addSequence(
  b: LayoutBuilder,
  attach: PortRef,
  sequence: string,
): PortRef {
  let cur = attach;
  for (const step of sequence) {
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

/** Заменяет до трёх прямых на переезды, если они есть в наборе. */
function useLevelCrossings(b: LayoutBuilder, inv: Inventory): void {
  if (inv.level <= 0) return;
  const neighbours = new Map<number, number[]>();
  for (const joint of b.joints) {
    for (const ref of [joint.a, joint.b]) {
      const list = neighbours.get(ref.piece) ?? [];
      list.push(ref === joint.a ? joint.b.piece : joint.a.piece);
      neighbours.set(ref.piece, list);
    }
  }
  let converted = 0;
  const limit = Math.min(inv.level, 3);
  for (const piece of b.pieces) {
    if (converted >= limit) break;
    if (piece.kind !== 'straight') continue;
    const adjacent = neighbours.get(piece.id) ?? [];
    if (adjacent.some((id) => b.pieces[id]?.kind === 'level')) continue;
    piece.kind = 'level';
    converted++;
  }
}

/**
 * «Тета»: два круга соединяет общий прямой участок между двумя стрелками.
 * Стрелки стоят на концах общего участка; плечи одной стрелки уходят в
 * разные круги. Поезд может пройти общий участок в обе стороны — всё зависит
 * от того, с какого круга он пришёл. Общий участок может быть мостом,
 * а отдельные прямые — переездами.
 */
function buildTheta(
  inv: Inventory,
  span: number,
  useBridge: boolean,
): ThetaSolution | null {
  if (span < 1 || inv.switch < 2) return null;
  const sequences = THETA_SEQUENCES[span];
  if (!sequences) return null;
  if (useBridge && (span !== 8 || inv.bridge < 1)) return null;
  if (!useBridge && inv.straight < span) return null;

  const b = new LayoutBuilder();
  const a = b.add('switch', null, 'stem');
  let cursor: PortRef = { piece: a.id, port: 'stem' };
  if (useBridge) {
    cursor = b.addBridge(cursor, 0);
  } else {
    for (let i = 0; i < span; i++) {
      const piece = b.add('straight', cursor, 'a');
      cursor = { piece: piece.id, port: 'b' };
    }
  }
  const c = b.add('switch', cursor, 'stem');

  // Плечи соединяем накрест: левое плечо A — с правым B и наоборот.
  // Так получаются два разных круга над и под общим участком.
  const pairs: [PortRef, PortRef, string][] = [
    [{ piece: a.id, port: 'l' }, { piece: c.id, port: 'r' }, sequences[0]],
    [{ piece: a.id, port: 'r' }, { piece: c.id, port: 'l' }, sequences[1]],
  ];
  for (const [from, to, sequence] of pairs) {
    const end = addSequence(b, from, sequence);
    try {
      b.connect(end, to, true, 8);
    } catch {
      return null;
    }
    if (hasCollisions(b.pieces, b.joints)) return null;
  }

  useLevelCrossings(b, inv);
  const counts = countPieces(b.pieces);
  if (
    counts.curve > inv.curve ||
    counts.straight > inv.straight ||
    counts.level > inv.level ||
    counts.bridge > inv.bridge ||
    counts.switch > inv.switch
  ) {
    return null;
  }
  if (inv.level > 0 && counts.level === 0) return null;

  // Для единообразия с остальными формами кладём тету горизонтально.
  const box = layoutBBox(b.pieces);
  if (box.maxY - box.minY > box.maxX - box.minX) {
    rotatePieces(b.pieces, b.joints, 90);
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
  _timeBudgetMs = 2000,
): ThetaSolution[] {
  if (
    inv.switch < 2 ||
    inv.curve < 20 ||
    inv.crossing > 0 ||
    inv.bridge > 1
  ) {
    return [];
  }

  // С мостом общий участок — это мост на 8 прямых; два круга дают ещё
  // по несколько прямых. Если прямых мало, мостовая тета не помещается.
  if (inv.bridge === 1) {
    if (inv.straight < 8) return [];
    const solution = buildTheta(inv, 8, true);
    return solution ? [solution] : [];
  }

  if (inv.straight < 1) return [];
  const out: ThetaSolution[] = [];
  for (let span = 8; span >= 1; span--) {
    const solution = buildTheta(inv, span, false);
    if (solution) out.push(solution);
    if (out.length >= 3) break;
  }
  return out;
}
