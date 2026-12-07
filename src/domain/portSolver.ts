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
