import type { Counts, Joint, PieceModel } from '../domain/types';
import type { LayoutCheck } from '../domain/verify';
import { checkLayout, hasCollisions, layoutFingerprint } from '../domain/verify';
import { countPieces } from '../domain/builder';
import { worldPort, type PartKind } from '../domain/geometry';
import { Alg } from './exact';
import { portById, pieceById, STANDARD_CATALOG } from './catalog';
import { ExactLayout, type PlacedPiece } from './layout';
import { rotateVector } from './pose';
import { buildBridgeEdge } from './bridgeEdge';
import { validateExactLayout, type ExactValidation } from './validate';

export interface WyeNode {
  a: PlacedPiece;
  b: PlacedPiece;
  c: PlacedPiece;
  stems: {
    a: { piece: number; port: 'stem' };
    b: { piece: number; port: 'stem' };
    c: { piece: number; port: 'stem' };
  };
}

export interface V2Solution {
  exact: ExactLayout;
  pieces: PieceModel[];
  joints: Joint[];
  counts: Counts;
  total: number;
  fingerprint: string;
  check: LayoutCheck;
  wyes: number;
  balloons: number;
}

const SWITCH = pieceById(STANDARD_CATALOG, 'switch')!;
const CURVE = pieceById(STANDARD_CATALOG, 'curve')!;
const STRAIGHT = pieceById(STANDARD_CATALOG, 'straight')!;
const LEVEL = pieceById(STANDARD_CATALOG, 'level')!;
const W = Alg.sqrt3.mul(Alg.rat(128));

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
const randInt = (rng: () => number, min: number, max: number) =>
  min + Math.floor(rng() * (max - min + 1));

/** Ставит трёхходовую развязку из трёх стрелок. */
export function placeWye(
  layout: ExactLayout,
  cursor: { piece: number; port: string } | null,
): WyeNode | null {
  let a: PlacedPiece;
  try {
    if (cursor) {
      const pose = layout.port(cursor.piece, cursor.port);
      const kind = portById(layout.pieces[cursor.piece].type, cursor.port)!.kind;
      a = layout.attach(SWITCH, 'stem', pose, kind, cursor);
    } else {
      a = layout.place(SWITCH, Alg.zero, Alg.zero, Alg.zero, 0);
    }
  } catch {
    return null;
  }
  const bp = rotateVector(W, Alg.rat(128), a.pose.h);
  const cp = rotateVector(W, Alg.rat(-128), a.pose.h);
  const b = layout.place(
    SWITCH,
    a.pose.x.add(bp.x),
    a.pose.y.add(bp.y),
    a.pose.z,
    a.pose.h + 16,
  );
  const c = layout.place(
    SWITCH,
    a.pose.x.add(cp.x),
    a.pose.y.add(cp.y),
    a.pose.z,
    a.pose.h + 8,
  );
  try {
    layout.connect({ piece: a.id, port: 'l' }, { piece: b.id, port: 'r' });
    layout.connect({ piece: a.id, port: 'r' }, { piece: c.id, port: 'l' });
    layout.connect({ piece: b.id, port: 'l' }, { piece: c.id, port: 'r' });
  } catch {
    return null;
  }
  return {
    a,
    b,
    c,
    stems: {
      a: { piece: a.id, port: 'stem' },
      b: { piece: b.id, port: 'stem' },
      c: { piece: c.id, port: 'stem' },
    },
  };
}

function addStraightRun(
  layout: ExactLayout,
  from: { piece: number; port: string },
  k: number,
  rng: () => number,
): { piece: number; port: string } | null {
  let cur = from;
  for (let i = 0; i < k; i++) {
    const kind = rng() < 0.25 ? LEVEL : STRAIGHT;
    const pose = layout.port(cur.piece, cur.port);
    const cursorKind = portById(layout.pieces[cur.piece].type, cur.port)!.kind;
    try {
      const next = layout.attach(kind, 'a', pose, cursorKind, cur);
      cur = { piece: next.id, port: 'b' };
    } catch {
      return null;
    }
  }
  return cur;
}

function addBalloon(layout: ExactLayout, wye: WyeNode): boolean {
  let cur: { piece: number; port: string } = wye.stems.b;
  for (let i = 0; i < 10; i++) {
    const pose = layout.port(cur.piece, cur.port);
    const cursorKind = portById(layout.pieces[cur.piece].type, cur.port)!.kind;
    try {
      const next = layout.attach(CURVE, 'b', pose, cursorKind, cur);
      cur = { piece: next.id, port: 'a' };
    } catch {
      return false;
    }
  }
  try {
    layout.connect(cur, wye.stems.c);
    return true;
  } catch {
    return false;
  }
}

interface Tree {
  children: Tree[];
}

function makeSubtree(internals: number, rng: () => number): Tree {
  if (internals <= 0) return { children: [] };
  const left = Math.floor(rng() * internals);
  const right = internals - 1 - left;
  return { children: [makeSubtree(left, rng), makeSubtree(right, rng)] };
}

function composition(n: number, k: number, rng: () => number): number[] {
  const out: number[] = [];
  let left = n;
  for (let i = 0; i < k - 1; i++) {
    const take = randInt(rng, 0, left);
    out.push(take);
    left -= take;
  }
  out.push(left);
  return out;
}

function buildTree(inv: InventoryLike, seed: number): {
  layout: ExactLayout;
  wyes: number;
  balloons: number;
} | null {
  const rng = makeRng(seed);
  const maxWyes = Math.floor(inv.switch / 3);
  const maxIByCurves = Math.floor(inv.curve / 10) - 3;
  const maxIByWyes = Math.floor((maxWyes - 4) / 2);
  const maxI = Math.min(maxIByCurves, maxIByWyes);
  if (maxI < 0) return null;
  const internals = randInt(rng, 0, maxI);
  const wyes = 4 + 2 * internals;

  const layout = new ExactLayout();
  const root = placeWye(layout, null);
  if (!root) return null;
  const split = composition(internals, 3, rng);
  const rootChildren = split.map((n) => makeSubtree(n, rng));
  const rootStems = [root.stems.a, root.stems.b, root.stems.c];
  let balloons = 0;
  let edgeStraights = 0;

  const grow = (node: Tree, stem: { piece: number; port: string }): boolean => {
    const k = randInt(rng, 2, 8);
    if (edgeStraights + k > inv.straight + inv.level) return false;
    const end = addStraightRun(layout, stem, k, rng);
    if (!end) return false;
    edgeStraights += k;
    const child = placeWye(layout, end);
    if (!child) return false;
    if (!node.children.length) {
      if (!addBalloon(layout, child)) return false;
      balloons++;
      return true;
    }
    if (node.children.length !== 2) return false;
    return (
      grow(node.children[0], child.stems.b) &&
      grow(node.children[1], child.stems.c)
    );
  };

  for (let i = 0; i < 3; i++) {
    if (!grow(rootChildren[i], rootStems[i])) return null;
  }
  return { layout, wyes, balloons };
}

interface InventoryLike {
  straight: number;
  curve: number;
  switch: number;
  level: number;
  crossing: number;
  bridge: number;
}

function headingDegrees(h: number): number {
  return h * 15;
}

const OLD_KIND: Record<string, PartKind> = {
  straight: 'straight',
  curve: 'curve',
  switch: 'switch',
  level: 'level',
  crossing: 'crossing',
  bridge: 'bridge',
};

export function convert(layout: ExactLayout): {
  pieces: PieceModel[];
  joints: Joint[];
} {
  const pieces: PieceModel[] = layout.pieces.map((p) => {
    const kind = OLD_KIND[p.type.id];
    if (!kind) throw new Error(`Нет старого вида для ${p.type.id}`);
    const x = p.pose.x.toNumber();
    const y = p.pose.y.toNumber();
    const heading = headingDegrees(p.pose.h);
    const piece: PieceModel = {
      id: p.id,
      kind,
      x,
      y,
      heading,
      ports: {},
      switchState: 0,
    };
    for (const port of p.type.ports) {
      piece.ports[port.id] = worldPort(kind, piece, port.id);
    }
    return piece;
  });
  const joints: Joint[] = layout.joints.map((j, id) => {
    const pa = pieces[j.a.piece].ports[j.a.port];
    const pb = pieces[j.b.piece].ports[j.b.port];
    return {
      id,
      a: j.a,
      b: j.b,
      x: (pa.x + pb.x) / 2,
      y: (pa.y + pb.y) / 2,
    };
  });
  return { pieces, joints };
}

/**
 * Конвертация точной сети с 3D-мостом в старую модель.
 * Четыре точные детали ramp + span + span + ramp (320 + 192 + 192 + 320)
 * схлопываются в один макропредмет «мост» длиной 1024 мм: старая модель и
 * рендер уже знают эту форму, а высота арки совпадает с 76.8 мм.
 */
export function convertWithBridgeMacro(layout: ExactLayout): {
  pieces: PieceModel[];
  joints: Joint[];
} {
  const isBridgePart = (id: number) => {
    const type = layout.pieces[id]?.type.id;
    return type === 'ramp' || type === 'span';
  };
  const bridgePieces = layout.pieces.filter((p) => isBridgePart(p.id));
  if (bridgePieces.length !== 4) {
    throw new Error(`Ожидался мост из 4 деталей, найдено ${bridgePieces.length}`);
  }
  const ramps = bridgePieces.filter((p) => p.type.id === 'ramp');
  if (ramps.length !== 2) throw new Error('В мосте должно быть 2 пандуса');

  // Пандус, чей низ стыкуется с обычной деталью, — начало моста.
  const externalJointFor = (piece: number, port: string) =>
    layout.joints.find(
      (j) =>
        (j.a.piece === piece && j.a.port === port) ||
        (j.b.piece === piece && j.b.port === port),
    );
  const startRamp = ramps.find((p) => {
    const joint = externalJointFor(p.id, 'low');
    if (!joint) return false;
    const other = joint.a.piece === p.id ? joint.b.piece : joint.a.piece;
    return !isBridgePart(other);
  });
  const endRamp = ramps.find((p) => {
    if (p.id === startRamp?.id) return false;
    const joint = externalJointFor(p.id, 'low');
    if (!joint) return false;
    const other = joint.a.piece === p.id ? joint.b.piece : joint.a.piece;
    return !isBridgePart(other);
  });
  if (!startRamp || !endRamp) throw new Error('Не найдены концы моста');

  // Мост встанет на место первой выброшенной детали, после остальных.
  const macroId = layout.pieces.length - bridgePieces.length;
  const macro: PieceModel = {
    id: macroId,
    kind: 'bridge',
    x: startRamp.pose.x.toNumber(),
    y: startRamp.pose.y.toNumber(),
    heading: headingDegrees(startRamp.pose.h),
    ports: {},
    switchState: 0,
  };
  macro.ports.a = worldPort('bridge', macro, 'a');
  macro.ports.b = worldPort('bridge', macro, 'b');

  const idMap = new Map<number, number>();
  const pieces: PieceModel[] = [];
  for (const p of layout.pieces) {
    if (isBridgePart(p.id)) continue;
    const kind = OLD_KIND[p.type.id];
    if (!kind) throw new Error(`Нет старого вида для ${p.type.id}`);
    const piece: PieceModel = {
      id: pieces.length,
      kind,
      x: p.pose.x.toNumber(),
      y: p.pose.y.toNumber(),
      heading: headingDegrees(p.pose.h),
      ports: {},
      switchState: 0,
    };
    for (const port of p.type.ports) {
      piece.ports[port.id] = worldPort(kind, piece, port.id);
    }
    idMap.set(p.id, pieces.length);
    pieces.push(piece);
  }
  idMap.set(startRamp.id, macroId);
  idMap.set(endRamp.id, macroId);
  pieces.push(macro);

  const joints: Joint[] = [];
  for (const j of layout.joints) {
    const mapped = (ref: { piece: number; port: string }) => {
      if (isBridgePart(ref.piece)) {
        if (ref.piece === startRamp.id && ref.port === 'low') {
          return { piece: macroId, port: 'a' };
        }
        if (ref.piece === endRamp.id && ref.port === 'low') {
          return { piece: macroId, port: 'b' };
        }
        return null;
      }
      const piece = idMap.get(ref.piece);
      return piece === undefined ? null : { piece, port: ref.port };
    };
    const a = mapped(j.a);
    const b = mapped(j.b);
    if (!a || !b) continue;
    const pa = pieces[a.piece].ports[a.port];
    const pb = pieces[b.piece].ports[b.port];
    if (!pa || !pb) continue;
    joints.push({
      id: joints.length,
      a,
      b,
      x: (pa.x + pb.x) / 2,
      y: (pa.y + pb.y) / 2,
    });
  }
  return { pieces, joints };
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
 * Генератор v2: точное дерево трёхходовых развязок с петлями-листьями.
 * Все стыки проверены в ℚ(√2,√3), затем сеть конвертируется в старую
 * модель для коллизий, маршрута поезда и UI.
 */
export function solveV2(
  inv: InventoryLike,
  seed: number,
): V2Solution | null {
  const built = buildTree(inv, seed);
  if (!built) return null;
  if (!built.layout.isFullyConnected()) return null;
  for (const p of built.layout.pieces) {
    for (const port of p.type.ports) {
      if (port.kind === 'sealed') continue;
      const used = built.layout.joints.some(
        (j) =>
          (j.a.piece === p.id && j.a.port === port.id) ||
          (j.b.piece === p.id && j.b.port === port.id),
      );
      if (!used) return null;
    }
  }
  let converted: { pieces: PieceModel[]; joints: Joint[] };
  try {
    converted = convert(built.layout);
  } catch {
    return null;
  }
  if (hasCollisions(converted.pieces, converted.joints)) return null;
  const counts = countPieces(converted.pieces);
  const check = checkLayout(converted.pieces, converted.joints, {
    piece: 0,
    entry: 'stem',
  });
  if (!check.ok) return null;
  return {
    exact: built.layout,
    pieces: converted.pieces,
    joints: converted.joints,
    counts,
    total: totalOf(counts),
    fingerprint: layoutFingerprint(converted.pieces),
    check,
    wyes: built.wyes,
    balloons: built.balloons,
  };
}

/** Несколько разных сетей v2. */
export function solveV2Many(
  inv: InventoryLike,
  seed = 1,
  budgetMs = 3000,
): V2Solution[] {
  if (inv.switch < 12 || inv.curve < 30) return [];
  const deadline = Date.now() + budgetMs;
  const out: V2Solution[] = [];
  const seen = new Set<string>();
  let attempt = 0;
  while (Date.now() < deadline && out.length < 4) {
    attempt++;
    const sol = solveV2(inv, seed + attempt * 7919);
    if (!sol) continue;
    if (seen.has(sol.fingerprint)) continue;
    seen.add(sol.fingerprint);
    out.push(sol);
    if (attempt > 60) break;
  }
  return out;
}


/** v2-сеть с точным 3D-мостом: ramp/span/span/ramp между двумя развязками. */
export function solveV2Bridge(inv: InventoryLike): {
  exact: ExactLayout;
  bridgeUses: number;
  validation: ExactValidation;
  crestZ: number;
} | null {
  if (inv.bridge < 1 || inv.switch < 6 || inv.curve < 20) return null;
  const layout = new ExactLayout();
  const root = placeWye(layout, null);
  if (!root) return null;
  const bridge = buildBridgeEdge(layout, root.stems.a);
  if (!bridge) return null;
  const child = placeWye(layout, bridge.end);
  if (!child) return null;
  if (!addBalloon(layout, root)) return null;
  if (!addBalloon(layout, child)) return null;
  const validation = validateExactLayout(layout);
  if (!validation.ok) return null;
  let crestZ = 0;
  for (const p of layout.pieces) {
    for (const port of Object.values(p.ports)) {
      const z = port.z.toNumber();
      if (z > crestZ) crestZ = z;
    }
  }
  return { exact: layout, bridgeUses: 1, validation, crestZ };
}

export interface BridgeSolution {
  exact: ExactLayout;
  pieces: PieceModel[];
  joints: Joint[];
  counts: Counts;
  total: number;
  fingerprint: string;
  check: LayoutCheck;
  crestZ: number;
  bridgeUses: number;
}

/**
 * Точная 3D-сеть с мостом в старой модели (мост = один макропредмет).
 * Нужна UI: маршрут поезда и рендер работают с существующим видом «мост».
 */
export function solveV2BridgeLayout(inv: InventoryLike): BridgeSolution | null {
  const solved = solveV2Bridge(inv);
  if (!solved) return null;
  let converted: { pieces: PieceModel[]; joints: Joint[] };
  try {
    converted = convertWithBridgeMacro(solved.exact);
  } catch {
    return null;
  }
  if (hasCollisions(converted.pieces, converted.joints)) return null;
  const counts = countPieces(converted.pieces);
  const check = checkLayout(converted.pieces, converted.joints, {
    piece: 0,
    entry: 'stem',
  });
  if (!check.ok) return null;
  return {
    exact: solved.exact,
    pieces: converted.pieces,
    joints: converted.joints,
    counts,
    total: totalOf(counts),
    fingerprint: layoutFingerprint(converted.pieces),
    check,
    crestZ: solved.crestZ,
    bridgeUses: solved.bridgeUses,
  };
}
