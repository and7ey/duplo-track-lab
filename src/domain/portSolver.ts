import { LayoutBuilder } from './builder';
import { checkLayout, layoutFingerprint, type LayoutCheck } from './verify';
import type { Inventory, Joint, PieceModel, PortRef } from './types';

export interface PortSolverOptions {
  inventory: Inventory;
  seed?: number;
  target?: number;
  timeBudgetMs?: number;
  maxDepth?: number;
  maxOpen?: number;
}

export interface PortSolution {
  pieces: PieceModel[];
  joints: Joint[];
  fingerprint: string;
  counts: ReturnType<typeof countPieces>;
  total: number;
  nodes: number;
  check: LayoutCheck;
}

function countPieces(pieces: PieceModel[]) {
  return {
    straight: pieces.filter((p) => p.kind === 'straight').length,
    curve: pieces.filter((p) => p.kind === 'curve').length,
    switch: pieces.filter((p) => p.kind === 'switch').length,
    level: pieces.filter((p) => p.kind === 'level').length,
    crossing: pieces.filter((p) => p.kind === 'crossing').length,
    bridge: pieces.filter((p) => p.kind === 'bridge').length,
  };
}

function totalOf(c: ReturnType<typeof countPieces>) {
  return (
    c.straight +
    c.curve +
    c.switch +
    c.level +
    c.crossing +
    c.bridge * 4
  );
}

function solution(
  pieces: PieceModel[],
  joints: Joint[],
  start: { piece: number; entry: string },
): PortSolution | null {
  const check = checkLayout(pieces, joints, start);
  if (!check.ok) return null;
  const counts = countPieces(pieces);
  return {
    pieces,
    joints,
    fingerprint: layoutFingerprint(pieces),
    counts,
    total: totalOf(counts),
    nodes: 0,
    check,
  };
}

function addSequence(
  b: LayoutBuilder,
  cursor: PortRef,
  seq: string,
): PortRef {
  let cur = cursor;
  for (const ch of seq) {
    if (ch === 'L') {
      const piece = b.add('curve', cur, 'a');
      cur = { piece: piece.id, port: 'b' };
    } else if (ch === 'R') {
      const piece = b.add('curve', cur, 'b');
      cur = { piece: piece.id, port: 'a' };
    } else {
      const piece = b.add('straight', cur, 'a');
      cur = { piece: piece.id, port: 'b' };
    }
  }
  return cur;
}

/** Разъезд на месте четырёх прямых: две стрелки и две встречные дуги. */
function addLens(b: LayoutBuilder, cursor: PortRef): PortRef {
  const a = b.add('switch', cursor, 'stem');
  let left: PortRef = { piece: a.id, port: 'l' };
  let piece = b.add('curve', left, 'b');
  left = { piece: piece.id, port: 'a' };
  piece = b.add('curve', left, 'b');
  left = { piece: piece.id, port: 'a' };
  const bb = b.add('switch', left, 'r');
  let right: PortRef = { piece: a.id, port: 'r' };
  piece = b.add('curve', right, 'a');
  right = { piece: piece.id, port: 'b' };
  piece = b.add('curve', right, 'a');
  right = { piece: piece.id, port: 'b' };
  b.connect(right, { piece: bb.id, port: 'l' }, false, 5);
  return { piece: bb.id, port: 'stem' };
}

/**
 * Восьмёрка + разъезд: пересечение 6376, две половины по 12 кривых и
 * 6 прямых; на первой половине четыре прямые заменены разъездом.
 * Это многосвязная сеть со стрелками и пересечением.
 */
function buildCrossingLens(inv: Inventory): PortSolution | null {
  if (
    inv.crossing < 1 ||
    inv.switch < 2 ||
    inv.curve < 28 ||
    inv.straight < 8
  ) {
    return null;
  }
  const first = 'SSSSRRRRSRRRLRRSRR';
  const second = 'SSSSLLLLSLLSLLRLLL';
  const b = new LayoutBuilder();
  const crossing = b.add('crossing', null, 'a');
  let cur = addLens(b, { piece: crossing.id, port: 'b' });
  cur = addSequence(b, cur, first.slice(4));
  b.connect(cur, { piece: crossing.id, port: 'c' }, false, 5);
  cur = addSequence(b, { piece: crossing.id, port: 'd' }, second);
  b.connect(cur, { piece: crossing.id, port: 'a' }, false, 8);
  return solution(b.pieces, b.joints, { piece: 0, entry: 'a' });
}

/** Dogbone: два стебля соединены, четыре открытых плеча замыкаются дугами. */
function buildDogbone(inv: Inventory): PortSolution | null {
  if (inv.switch < 2 || inv.curve < 20) return null;
  const b = new LayoutBuilder();
  const a = b.add('switch', null, 'stem');
  const c = b.add('switch', { piece: a.id, port: 'stem' }, 'stem');
  const lane = (
    start: PortRef,
    target: PortRef,
    turn: 1 | -1,
  ) => {
    let cur = start;
    for (let i = 0; i < 10; i++) {
      const piece = b.add('curve', cur, turn > 0 ? 'a' : 'b');
      cur = { piece: piece.id, port: turn > 0 ? 'b' : 'a' };
    }
    b.connect(cur, target, false, 5);
  };
  lane({ piece: a.id, port: 'l' }, { piece: c.id, port: 'r' }, 1);
  lane({ piece: a.id, port: 'r' }, { piece: c.id, port: 'l' }, -1);
  return solution(b.pieces, b.joints, { piece: 0, entry: 'stem' });
}

/** Восьмёрка: одно пересечение 6376 и две половины по 12 кривых. */
function buildCrossingEight(inv: Inventory): PortSolution | null {
  if (inv.crossing < 1 || inv.curve < 24 || inv.straight < 2) return null;
  const built = new LayoutBuilder().buildFigureEight();
  return solution(built.pieces, built.joints, { piece: 0, entry: 'a' });
}

/**
 * Порт-графовый конструктор сетей. Собирает сети из узлов (стрелки,
 * пересечения) и замыкает открытые порты дугами. Сейчас поддержаны две
 * проверенные топологии: dogbone и восьмёрка через 6376.
 */
export function solvePortGraph(
  options: PortSolverOptions,
): PortSolution | null {
  const inv = options.inventory;
  // Самая богатая топология: пересечение + разъезд.
  if (inv.crossing > 0 && inv.switch >= 2) {
    const combined = buildCrossingLens(inv);
    if (combined) return combined;
  }
  const preferCrossing =
    inv.crossing > 0 && (options.seed ?? 0) % 2 === 0;
  if (preferCrossing) {
    const crossing = buildCrossingEight(inv);
    if (crossing) return crossing;
  }
  const dogbone = buildDogbone(inv);
  if (dogbone) return dogbone;
  return buildCrossingEight(inv);
}
