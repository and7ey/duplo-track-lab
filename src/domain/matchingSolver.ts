import { LayoutBuilder } from './builder';
import { checkLayout, hasCollisions } from './verify';
import { aStarPath, stepPose, type Step } from './astar';
import { localPaths, toWorld } from './geometry';
import type { Inventory, PortRef } from './types';

export interface MatchingSolution {
  pieces: LayoutBuilder['pieces'];
  joints: LayoutBuilder['joints'];
  counts: {
    straight: number;
    curve: number;
    switch: number;
    level: number;
    crossing: number;
    bridge: number;
  };
  total: number;
}

const CELL = 64;
const key = (x: number, y: number) =>
  `${Math.round(x / CELL)}:${Math.round(y / CELL)}`;

function occupancy(
  b: LayoutBuilder,
  ignore: { x: number; y: number }[],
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

function usedOf(): Inventory {
  return {
    straight: 0,
    curve: 0,
    switch: 0,
    level: 0,
    crossing: 0,
    bridge: 0,
  };
}

function addPath(
  b: LayoutBuilder,
  open: PortRef[],
  used: Inventory,
  inv: Inventory,
  attach: PortRef,
  path: Step[],
): { end: PortRef; open: PortRef[]; used: Inventory } | null {
  let cur: PortRef | null = attach;
  const nextOpen = open.filter(
    (o) => !(o.piece === attach.piece && o.port === attach.port),
  );
  const u = { ...used };
  for (const k of path) {
    if (!cur) return null;
    if (k === 'S') {
      if (u.straight + u.level >= inv.straight + inv.level) return null;
      u.straight++;
      const p = b.add('straight', cur, 'a');
      cur = { piece: p.id, port: 'b' };
    } else {
      if (u.curve >= inv.curve) return null;
      u.curve++;
      const p = b.add('curve', cur, k === 'R' ? 'b' : 'a');
      cur = { piece: p.id, port: k === 'R' ? 'a' : 'b' };
    }
  }
  return { end: cur, open: nextOpen, used: u };
}

function matching(
  b: LayoutBuilder,
  open: PortRef[],
  used: Inventory,
  inv: Inventory,
  deadline: number,
  depth = 0,
  debug = false,
): boolean {
  if (Date.now() > deadline) return false;
  if (open.length === 0) {
    const ok = checkLayout(b.pieces, b.joints, { piece: 0, entry: 'a' }).ok;
    if (debug) console.log('complete check', ok);
    return ok;
  }
  const A = open[0];
  for (let i = 1; i < open.length; i++) {
    const B = open[i];
    const pa = b.portPose(A);
    const pb = b.portPose(B);
    const blocked = occupancy(b, [pa, pb]);
    const path = aStarPath({
      start: pa,
      target: pb,
      blocked,
      maxCurves: inv.curve - used.curve,
      maxStraights: inv.straight + inv.level - used.straight - used.level,
      slop: 8,
      nodeLimit: 300000,
    });
    if (debug) {
      console.log(
        'depth',
        depth,
        'pair',
        `${A.piece}.${A.port}`,
        `${B.piece}.${B.port}`,
        'dist',
        Math.round(Math.hypot(pa.x - pb.x, pa.y - pb.y)),
        'path',
        path ? path.length : null,
      );
    }
    if (!path) continue;
    const pieces = b.pieces.length;
    const joints = b.joints.length;
    const res = addPath(b, open, used, inv, A, path);
    if (!res) {
      b.pieces.length = pieces;
      b.joints.length = joints;
      continue;
    }
    b.connect(res.end, B, true, 8);
    if (!hasCollisions(b.pieces, b.joints)) {
      if (
        matching(
          b,
          res.open.filter(
            (o) => !(o.piece === B.piece && o.port === B.port),
          ),
          res.used,
          inv,
          deadline,
          depth + 1,
          debug,
        )
      ) {
        return true;
      }
    }
    b.pieces.length = pieces;
    b.joints.length = joints;
  }
  return false;
}

function counts(pieces: LayoutBuilder['pieces']) {
  return {
    straight: pieces.filter((p) => p.kind === 'straight').length,
    curve: pieces.filter((p) => p.kind === 'curve').length,
    switch: pieces.filter((p) => p.kind === 'switch').length,
    level: pieces.filter((p) => p.kind === 'level').length,
    crossing: pieces.filter((p) => p.kind === 'crossing').length,
    bridge: pieces.filter((p) => p.kind === 'bridge').length,
  };
}

export function solveMatching(
  inv: Inventory,
  seed = 1,
  timeBudgetMs = 15000,
  debug = false,
): MatchingSolution | null {
  if (inv.crossing < 1 || inv.switch < 2) return null;
  let state = seed >>> 0;
  const rng = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const deadline = Date.now() + timeBudgetMs;
  for (let attempt = 0; attempt < 10; attempt++) {
    if (Date.now() > deadline) break;
    const b = new LayoutBuilder();
    const cross = b.add('crossing', null, 'a');
    let open: PortRef[] = ['a', 'b', 'c', 'd'].map((port) => ({
      piece: cross.id,
      port,
    }));
    const used = usedOf();
    used.crossing = 1;
    let ok = true;
    for (let sw = 0; sw < 2; sw++) {
      const attach = open[Math.floor(rng() * open.length)];
      const n = Math.floor(rng() * 5);
      const path: Step[] = [];
      let pose = b.portPose(attach);
      for (let i = 0; i < n; i++) {
        const k: Step = rng() < 0.5 ? 'S' : rng() < 0.5 ? 'L' : 'R';
        path.push(k);
        pose = stepPose(pose, k);
      }
      const res = addPath(b, open, used, inv, attach, path);
      if (!res) {
        ok = false;
        break;
      }
      const swPiece = b.add('switch', res.end, 'stem');
      used.switch++;
      open = res.open;
      open.push(
        { piece: swPiece.id, port: 'l' },
        { piece: swPiece.id, port: 'r' },
      );
      if (hasCollisions(b.pieces, b.joints)) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    if (debug) console.log('attempt', attempt, 'open', open.length);
    if (matching(b, open, used, inv, deadline, 0, debug)) {
      const c = counts(b.pieces);
      return {
        pieces: b.pieces,
        joints: b.joints,
        counts: c,
        total:
          c.straight +
          c.curve +
          c.switch +
          c.level +
          c.crossing +
          c.bridge * 4,
      };
    }
  }
  return null;
}
