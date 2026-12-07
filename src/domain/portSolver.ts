import { MM, angleDiff, distance, normDeg, rotate, type Pose } from './geometry';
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

type Step = 'S' | 'L' | 'R';
const LAT = MM.curveLateral;

function stepPose(p: Pose, k: Step): Pose {
  if (k === 'S') {
    const d = rotate(MM.straight, 0, p.h);
    return { x: p.x + d.x, y: p.y + d.y, h: p.h };
  }
  const sign = k === 'L' ? 1 : -1;
  const d = rotate(MM.straight, LAT, p.h + (k === 'L' ? 0 : -30));
  return {
    x: p.x + d.x,
    y: p.y + d.y,
    h: normDeg(p.h + sign * 30),
  };
}

function hasFourRun(s: string): number {
  for (let i = 0; i + 4 <= s.length; i++) {
    if (s.slice(i, i + 4) === 'SSSS') return i;
  }
  return -1;
}

/** Перебор кривых и позиций прямых; ищет половину с блоком SSSS под разъезд. */
function searchHalfBlock(
  from: Pose,
  to: Pose,
  rng: () => number,
  deadline?: number,
): string | null {
  const masks: number[] = [];
  for (let m = 0; m < 4096; m++) masks.push(m);
  masks.sort(() => rng() - 0.5);
  for (let pos = 0; pos <= 12; pos++) {
    if (deadline && Date.now() > deadline) return null;
    // Блок SSSS и ещё две прямые в любых промежутках.
    for (let a = 0; a <= 12; a++) {
      if (deadline && Date.now() > deadline) return null;
      for (let b = a; b <= 12; b++) {
        for (const mask of masks) {
          const events = new Array(13).fill(0);
          events[pos] += 4;
          events[a] += 1;
          events[b] += 1;
          let seq = '';
          for (let i = 0; i < 13; i++) {
            seq += 'S'.repeat(events[i]);
            if (i < 12) seq += mask & (1 << i) ? 'L' : 'R';
          }
          let p = from;
          for (const k of seq) p = stepPose(p, k as Step);
          if (
            distance(p, to) <= 8 &&
            angleDiff(p.h, to.h) > 179.5
          ) {
            return seq;
          }
        }
      }
    }
  }
  return null;
}

function addHalf(
  b: LayoutBuilder,
  cursor: PortRef,
  seq: string,
  lensAt = -1,
): PortRef {
  let cur = cursor;
  for (let i = 0; i < seq.length; ) {
    if (i === lensAt) {
      cur = addLens(b, cur);
      i += 4;
    } else {
      cur = addSequence(b, cur, seq[i]);
      i++;
    }
  }
  return cur;
}

/** Пересечение + разъезд, найденный поиском половин, а не фиксированной строкой. */
function buildCrossingLensSearch(
  inv: Inventory,
  rng: () => number,
  deadline?: number,
): PortSolution | null {
  if (
    inv.crossing < 1 ||
    inv.switch < 2 ||
    inv.curve < 28 ||
    inv.straight < 8
  ) {
    return null;
  }
  const A1 = { x: 64, y: 0, h: 0 };
  const B0 = { x: -32, y: -55.42562584220407, h: 240 };
  const B1 = { x: 32, y: 55.42562584220407, h: 60 };
  const A0 = { x: -64, y: 0, h: 180 };
  const p1 = searchHalfBlock(A1, B0, rng, deadline);
  const p2 = searchHalfBlock(B1, A0, rng, deadline);
  if (!p1 || !p2) return null;
  const b = new LayoutBuilder();
  const crossing = b.add('crossing', null, 'a');
  let cur = addHalf(b, { piece: crossing.id, port: 'b' }, p1, hasFourRun(p1));
  b.connect(cur, { piece: crossing.id, port: 'c' }, false, 8);
  cur = addHalf(b, { piece: crossing.id, port: 'd' }, p2);
  b.connect(cur, { piece: crossing.id, port: 'a' }, false, 8);
  return solution(b.pieces, b.joints, { piece: 0, entry: 'a' });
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
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function solvePortGraph(
  options: PortSolverOptions,
): PortSolution | null {
  const inv = options.inventory;
  const rng = mulberry32(options.seed ?? 1);
  const deadline = Date.now() + (options.timeBudgetMs ?? 8000);
  // Самая богатая топология: пересечение + разъезд.
  if (inv.crossing > 0 && inv.switch >= 2) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const combined = buildCrossingLensSearch(inv, rng, deadline);
      if (combined) return combined;
    }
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
