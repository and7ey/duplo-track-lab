import { countPieces } from '../domain/builder';
import type { Counts, Inventory, Joint, PieceModel } from '../domain/types';
import { checkLayout, hasCollisions, layoutFingerprint } from '../domain/verify';
import { connectorsMate, pieceById, portById, STANDARD_CATALOG } from './catalog';
import { ExactLayout } from './layout';
import { Alg } from './exact';
import { convert, placeWye, type WyeNode } from './wye';
import { validateExactLayout } from './validate';
import { approachKey, buildReachTable } from './reachability';

export interface NetworkDfsOptions {
  start?: 'wye' | 'crossing';
  lookahead?: number;
  maxPieces?: number;
  maxNodes?: number;
  maxResults?: number;
  timeMs?: number;
  seed?: number;
}

export interface NetworkDfsSolution {
  exact: ExactLayout;
  pieces: PieceModel[];
  joints: Joint[];
  counts: Counts;
  total: number;
  fingerprint: string;
  check: ReturnType<typeof checkLayout>;
  nodes: number;
}

interface OpenPort {
  piece: number;
  port: string;
}

interface WyeState {
  node: WyeNode;
  open: Set<string>;
}

const CURVE = pieceById(STANDARD_CATALOG, 'curve')!;
const STRAIGHT = pieceById(STANDARD_CATALOG, 'straight')!;
const CROSSING = pieceById(STANDARD_CATALOG, 'crossing')!;
const LEVEL = pieceById(STANDARD_CATALOG, 'level')!;
const key = (p: OpenPort) => `${p.piece}.${p.port}`;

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

function shuffle<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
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

function addRun(
  layout: ExactLayout,
  from: OpenPort,
  k: number,
  rng: () => number,
): { end: OpenPort; usedStraight: number; usedLevel: number } | null {
  let cur = from;
  let usedStraight = 0;
  let usedLevel = 0;
  for (let i = 0; i < k; i++) {
    const level = rng() < 0.3;
    const type = level ? LEVEL : STRAIGHT;
    const pose = layout.port(cur.piece, cur.port);
    const kind = portById(layout.pieces[cur.piece].type, cur.port)!.kind;
    try {
      const next = layout.attach(type, 'a', pose, kind, cur);
      cur = { piece: next.id, port: 'b' };
      if (level) usedLevel++;
      else usedStraight++;
    } catch {
      return null;
    }
  }
  return { end: cur, usedStraight, usedLevel };
}

function addBalloon(
  layout: ExactLayout,
  wye: WyeNode,
): { usedCurve: number } | null {
  let cur: OpenPort = wye.stems.b;
  for (let i = 0; i < 10; i++) {
    const pose = layout.port(cur.piece, cur.port);
    const kind = portById(layout.pieces[cur.piece].type, cur.port)!.kind;
    try {
      const next = layout.attach(CURVE, 'b', pose, kind, cur);
      cur = { piece: next.id, port: 'a' };
    } catch {
      return null;
    }
  }
  try {
    layout.connect(cur, wye.stems.c);
    return { usedCurve: 10 };
  } catch {
    return null;
  }
}

/**
 * Точный сетевой DFS из трёхходовых развязок.
 *
 * Состояние: ExactLayout, открытые стебли и счётчики деталей.
 * Действия: вырастить ещё одну развязку, замкнуть два стебля петлёй,
 * соединить два открытых порта точным стыком. Порт выбирается по MCV,
 * неудачные ветки откатываются.
 */
export function solveNetworkDfs(
  inv: Inventory,
  options: NetworkDfsOptions = {},
): NetworkDfsSolution[] {
  if (inv.switch < 3) return [];
  const maxPieces = options.maxPieces ?? 70;
  const maxNodes = options.maxNodes ?? 20000;
  const maxResults = options.maxResults ?? 3;
  const deadline = Date.now() + (options.timeMs ?? 5000);
  const reach = buildReachTable(options.lookahead ?? 6);
  const rng = makeRng(options.seed ?? 1);
  const available: Record<string, number> = {
    switch: inv.switch,
    curve: inv.curve,
    straight: inv.straight,
    level: inv.level,
    crossing: inv.crossing,
    bridge: inv.bridge,
  };
  const layout = new ExactLayout();
  const open: OpenPort[] = [];
  const wyes: WyeState[] = [];
  const crossingStart = options.start === 'crossing';
  if (crossingStart) {
    if (inv.crossing < 1) return [];
    const crossing = layout.place(CROSSING, Alg.zero, Alg.zero, Alg.zero, 0);
    available.crossing--;
    for (const p of CROSSING.ports) {
      if (p.kind !== 'sealed') open.push({ piece: crossing.id, port: p.id });
    }
  } else {
    const root = placeWye(layout, null);
    if (!root) return [];
    available.switch -= 3;
    open.push(root.stems.a, root.stems.b, root.stems.c);
    wyes.push({
      node: root,
      open: new Set([
        key(root.stems.a),
        key(root.stems.b),
        key(root.stems.c),
      ]),
    });
  }
  const startEntry = crossingStart ? 'a' : 'stem';
  const results: NetworkDfsSolution[] = [];
  const seen = new Set<string>();
  const visited = new Set<string>();
  let nodes = 0;

  const snapshot = () => ({
    pieces: layout.pieces.length,
    joints: layout.joints.length,
    open: open.slice(),
    wyes: wyes.map((w) => ({
      node: w.node,
      open: new Set(w.open),
    })),
    available: { ...available },
  });
  const restore = (s: ReturnType<typeof snapshot>) => {
    layout.pieces.length = s.pieces;
    layout.joints.length = s.joints;
    open.length = 0;
    open.push(...s.open);
    wyes.length = 0;
    wyes.push(...s.wyes);
    for (const k of Object.keys(available)) available[k] = s.available[k];
  };
  const removeOpen = (p: OpenPort) => {
    const k = key(p);
    const idx = open.findIndex((x) => key(x) === k);
    if (idx >= 0) open.splice(idx, 1);
    for (const w of wyes) {
      if (w.open.delete(k)) break;
    }
  };

  const finish = () => {
    const valid = validateExactLayout(layout);
    if (!valid.ok) return;
    let converted: { pieces: PieceModel[]; joints: Joint[] };
    try {
      converted = convert(layout);
    } catch {
      return;
    }
    if (hasCollisions(converted.pieces, converted.joints)) return;
    const check = checkLayout(converted.pieces, converted.joints, {
      piece: 0,
      entry: startEntry,
    });
    if (!check.ok) return;
    const counts = countPieces(converted.pieces);
    const fingerprint = layoutFingerprint(converted.pieces);
    if (seen.has(fingerprint)) return;
    seen.add(fingerprint);
    const exact = new ExactLayout();
    exact.pieces = layout.pieces.slice();
    exact.joints = layout.joints.slice();
    results.push({
      exact,
      pieces: converted.pieces,
      joints: converted.joints,
      counts,
      total: totalOf(counts),
      fingerprint,
      check,
      nodes,
    });
  };

  const wyeOf = (port: OpenPort): WyeState | undefined =>
    wyes.find((w) => w.open.has(key(port)));

  const actions = (port: OpenPort): number => {
    let n = 0;
    if (available.switch >= 3) n++;
    if (available.crossing >= 1) n++;
    const w = wyeOf(port);
    if (w) {
      const b = key(w.node.stems.b);
      const c = key(w.node.stems.c);
      const isBC =
        (port.piece === w.node.stems.b.piece && port.port === 'stem') ||
        (port.piece === w.node.stems.c.piece && port.port === 'stem');
      if (isBC && w.open.has(b) && w.open.has(c) && available.curve >= 10) {
        n++;
      }
    }
    for (const other of open) {
      if (other === port) continue;
      const pa = layout.port(port.piece, port.port);
      const pb = layout.port(other.piece, other.port);
      if (
        pa.x.equals(pb.x) &&
        pa.y.equals(pb.y) &&
        pa.z.equals(pb.z) &&
        (pa.h + 12) % 24 === pb.h
      ) {
        n++;
      }
    }
    return n;
  };

  const mcv = (): OpenPort | null => {
    let best: OpenPort | null = null;
    let bestScore = Infinity;
    for (const p of open) {
      let s = actions(p);
      if (open.length > 1) {
        const pa = layout.port(p.piece, p.port);
        let reachable = 0;
        for (const other of open) {
          if (other === p) continue;
          const pb = layout.port(other.piece, other.port);
          if (reach.has(approachKey(pa, pb))) reachable++;
        }
        s = s * 100 + reachable;
      }
      if (s < bestScore) {
        bestScore = s;
        best = p;
      }
    }
    return bestScore === 0 ? null : best;
  };

  const dfs = (): void => {
    if (
      Date.now() > deadline ||
      nodes++ > maxNodes ||
      results.length >= maxResults
    ) {
      return;
    }
    if (!open.length) {
      finish();
      return;
    }
    if (layout.pieces.length >= maxPieces) return;
    const stateKey = open
      .map((p) => {
        const pose = layout.port(p.piece, p.port);
        return `${pose.x.toString()}|${pose.y.toString()}|${pose.z.toString()}|${pose.h}`;
      })
      .sort()
      .join(';') + `|${available.switch}|${available.curve}|${available.straight}|${available.level}|${available.crossing}`;
    if (visited.has(stateKey)) return;
    visited.add(stateKey);
    const port = mcv();
    if (!port) return;
    const w = wyeOf(port);

    // 1. Петля, если это стебель развязки и оба B/C открыты.
    if (w) {
      const b = w.node.stems.b;
      const c = w.node.stems.c;
      const isB = port.piece === b.piece && port.port === b.port;
      const isC = port.piece === c.piece && port.port === c.port;
      if ((isB || isC) && w.open.has(key(b)) && w.open.has(key(c))) {
        if (available.curve >= 10) {
          const snap = snapshot();
          const balloon = addBalloon(layout, w.node);
          if (balloon) {
            available.curve -= balloon.usedCurve;
            removeOpen(b);
            removeOpen(c);
            dfs();
          }
          restore(snap);
          if (Date.now() > deadline || nodes > maxNodes || results.length >= maxResults) return;
        }
      }
    }

    // 2. Вырастить новую развязку.
    if (available.switch >= 3) {
      const lengths = shuffle([2, 3, 4, 5, 6], rng);
      for (const k of lengths) {
        if (
          available.straight + available.level < k ||
          layout.pieces.length + k + 3 > maxPieces
        ) {
          continue;
        }
        const snap = snapshot();
        const run = addRun(layout, port, k, rng);
        if (run) {
          available.straight -= run.usedStraight;
          available.level -= run.usedLevel;
          const child = placeWye(layout, run.end);
          if (child) {
            available.switch -= 3;
            removeOpen(port);
            open.push(child.stems.b, child.stems.c);
            wyes.push({
              node: child,
              open: new Set([key(child.stems.b), key(child.stems.c)]),
            });
            dfs();
          }
        }
        restore(snap);
        if (Date.now() > deadline || nodes > maxNodes || results.length >= maxResults) return;
      }
    }

    // 3. Поставить X-пересечение как узел.
    if (available.crossing >= 1) {
      const entries = CROSSING.ports.filter((p) => p.kind !== 'sealed');
      for (const entry of shuffle(entries, rng)) {
        const snap = snapshot();
        try {
          const pose = layout.port(port.piece, port.port);
          const kind = portById(layout.pieces[port.piece].type, port.port)!.kind;
          if (!connectorsMate(kind, entry.kind)) {
            restore(snap);
            continue;
          }
          const placed = layout.attach(CROSSING, entry.id, pose, kind, {
            piece: port.piece,
            port: port.port,
          });
          available.crossing--;
          removeOpen(port);
          for (const p of CROSSING.ports) {
            if (p.id === entry.id || p.kind === 'sealed') continue;
            open.push({ piece: placed.id, port: p.id });
          }
          dfs();
        } catch {
          // откат
        }
        restore(snap);
        if (Date.now() > deadline || nodes > maxNodes || results.length >= maxResults) return;
      }
    }

    // 4. Точный стык с другим открытым портом.
    const joins = shuffle(
      open.filter((other) => {
        if (other === port) return false;
        const pa = layout.port(port.piece, port.port);
        const pb = layout.port(other.piece, other.port);
        return (
          pa.x.equals(pb.x) &&
          pa.y.equals(pb.y) &&
          pa.z.equals(pb.z) &&
          (pa.h + 12) % 24 === pb.h
        );
      }),
      rng,
    );
    for (const other of joins) {
      const snap = snapshot();
      try {
        layout.connect(
          { piece: port.piece, port: port.port },
          { piece: other.piece, port: other.port },
        );
        removeOpen(port);
        removeOpen(other);
        dfs();
      } catch {
        // откат
      }
      restore(snap);
      if (Date.now() > deadline || nodes > maxNodes || results.length >= maxResults) return;
    }
  };

  dfs();
  return results;
}
