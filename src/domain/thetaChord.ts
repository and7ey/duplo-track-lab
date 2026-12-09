import type { Counts, Inventory, Joint, PieceModel } from './types';
import {
  MM,
  placementFromPort,
  rotate,
  worldPort,
  type PartKind,
  type Pose,
} from './geometry';
import {
  checkNetworkLayout,
  hasCollisions,
  layoutFingerprint,
  type LayoutCheck,
} from './verify';

export interface ThetaChordSolution {
  pieces: PieceModel[];
  joints: Joint[];
  counts: Counts;
  total: number;
  fingerprint: string;
  check: LayoutCheck;
}

function nextPose(p: Pose, ch: 'S' | 'L' | 'R'): Pose {
  if (ch === 'S') {
    const r = rotate(MM.straight, 0, p.h);
    return { x: p.x + r.x, y: p.y + r.y, h: p.h };
  }
  const lateral = ch === 'L' ? MM.curveLateral : -MM.curveLateral;
  const r = rotate(MM.straight, lateral, p.h);
  return {
    x: p.x + r.x,
    y: p.y + r.y,
    h: (((p.h + (ch === 'L' ? MM.curveTurn : -MM.curveTurn)) % 360) + 360) % 360,
  };
}

function path(
  start: Pose,
  target: Pose,
  maxSteps: number,
): ('S' | 'L' | 'R')[] | null {
  const key = (p: Pose) =>
    `${Math.round(p.x / 2)}:${Math.round(p.y / 2)}:${Math.round(p.h / 30)}`;
  const dist = (p: Pose) => Math.hypot(p.x - target.x, p.y - target.y);
  const hd = (p: Pose) =>
    Math.abs(((((p.h - target.h + 180) % 360) + 360) % 360) - 180);
  const done = (p: Pose) => dist(p) < 0.35 && hd(p) < 0.5;
  let beam: { p: Pose; seq: ('S' | 'L' | 'R')[] }[] = [{ p: start, seq: [] }];
  const seen = new Set([key(start)]);
  for (let d = 0; d < maxSteps; d++) {
    const next: typeof beam = [];
    for (const n of beam) {
      if (d > 0 && done(n.p)) return n.seq;
      for (const ch of ['S', 'L', 'R'] as const) {
        const q = nextPose(n.p, ch);
        const k = key(q);
        if (seen.has(k)) continue;
        seen.add(k);
        next.push({ p: q, seq: [...n.seq, ch] });
      }
    }
    if (!next.length) return null;
    next.sort((a, b) => dist(a.p) + hd(a.p) * 0.5 - (dist(b.p) + hd(b.p) * 0.5));
    beam = next.slice(0, 5000);
    for (const n of beam) if (done(n.p)) return n.seq;
  }
  return null;
}

function addPath(
  pieces: PieceModel[],
  joints: Joint[],
  start: { piece: number; port: string },
  seq: ('S' | 'L' | 'R')[],
): { piece: number; port: string } {
  let cur = start;
  for (const ch of seq) {
    const kind: PartKind = ch === 'S' ? 'straight' : 'curve';
    const entry = ch === 'R' ? 'b' : 'a';
    const next = ch === 'R' ? 'a' : 'b';
    const pose = placementFromPort(kind, entry, pieces[cur.piece].ports[cur.port]);
    const piece: PieceModel = {
      id: pieces.length,
      kind,
      x: pose.x,
      y: pose.y,
      heading: pose.heading,
      ports: {},
      switchState: 0,
    };
    for (const p of ['a', 'b']) piece.ports[p] = worldPort(kind, piece, p);
    pieces.push(piece);
    const pa = pieces[cur.piece].ports[cur.port];
    const pb = piece.ports[entry];
    joints.push({
      id: joints.length,
      a: cur,
      b: { piece: piece.id, port: entry },
      x: (pa.x + pb.x) / 2,
      y: (pa.y + pb.y) / 2,
    });
    cur = { piece: piece.id, port: next };
  }
  return cur;
}

/**
 * Тета с центральной хордой: две стрелки лицом друг к другу, центральный
 * путь stem–stem и два внешних пути l–r / r–l. Это сеть, а не шаблон.
 */
export function solveThetaChord(
  inv: Inventory,
  seed = 1,
  avoid?: Set<string>,
): ThetaChordSolution | null {
  if (inv.switch < 2 || inv.curve < 20) return null;
  const halves = [512, 640, 768];
  let fallback: ThetaChordSolution | null = null;
  const start = Math.abs(seed) % halves.length;
  for (let hi = 0; hi < halves.length; hi++) {
    const half = halves[(start + hi) % halves.length];
    const pieces: PieceModel[] = [];
    const joints: Joint[] = [];
    const addSwitch = (x: number, heading: number): PieceModel => {
      const piece: PieceModel = {
        id: pieces.length,
        kind: 'switch',
        x,
        y: 0,
        heading,
        ports: {},
        switchState: 0,
      };
      for (const p of ['stem', 'l', 'r']) {
        piece.ports[p] = worldPort('switch', piece, p);
      }
      pieces.push(piece);
      return piece;
    };
    const a = addSwitch(-half, 180);
    const b = addSwitch(half, 0);
    const pairs: [string, string][] = [
      ['stem', 'stem'],
      ['l', 'r'],
      ['r', 'l'],
    ];
    let ok = true;
    for (const [pa, pb] of pairs) {
      const p1 = a.ports[pa];
      const p2 = b.ports[pb];
      const seq = path(p1, { x: p2.x, y: p2.y, h: (p2.h + 180) % 360 }, 30);
      if (!seq) {
        ok = false;
        break;
      }
      const end = addPath(pieces, joints, { piece: a.id, port: pa }, seq);
      const pe = pieces[end.piece].ports[end.port];
      joints.push({
        id: joints.length,
        a: end,
        b: { piece: b.id, port: pb },
        x: (pe.x + p2.x) / 2,
        y: (pe.y + p2.y) / 2,
      });
    }
    if (!ok) continue;
    const counts: Counts = {
      straight: pieces.filter((p) => p.kind === 'straight').length,
      curve: pieces.filter((p) => p.kind === 'curve').length,
      switch: pieces.filter((p) => p.kind === 'switch').length,
      level: 0,
      crossing: 0,
      bridge: 0,
    };
    if (counts.curve > inv.curve || counts.straight > inv.straight + inv.level) {
      continue;
    }
    if (hasCollisions(pieces, joints)) continue;
    const check = checkNetworkLayout(pieces, joints, { piece: a.id, entry: 'stem' });
    if (!check.ok) continue;
    const fingerprint = layoutFingerprint(pieces);
    if (avoid?.has(fingerprint)) {
      fallback = {
        pieces,
        joints,
        counts,
        total: counts.straight + counts.curve + counts.switch,
        fingerprint,
        check,
      };
      continue;
    }
    return {
      pieces,
      joints,
      counts,
      total: counts.straight + counts.curve + counts.switch,
      fingerprint,
      check,
    };
  }
  return fallback;
}
