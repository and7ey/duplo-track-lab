import {
  MM,
  PARTS,
  otherPort,
  localPaths,
  toWorld,
  worldPort,
  distance,
  normDeg,
  rotate,
  type PartKind,
  type Pose,
  type Vec,
} from './geometry';
import type {
  BBox,
  Joint,
  LayoutNameKey,
  PieceModel,
  PortRef,
} from './types';

export interface Traversal {
  piece: number;
  from: string;
  to: string;
}

export interface LayoutCheck {
  ok: boolean;
  reasons: string[];
  bbox: BBox;
  /** Сколько кругов нужно, чтобы проехать по всем деталям. */
  lapsToCover: number;
  route: Traversal[];
  routePoints: Vec[];
  routeLength: number;
}

const CLEARANCE_LIMIT = 60;

export function traversalOptions(
  piece: PieceModel,
  entry: string,
): string[] {
  if (piece.kind === 'switch') {
    if (entry === 'stem') return ['l', 'r'];
    if (entry === 'l' || entry === 'r') return ['stem'];
    throw new Error(`Неизвестный порт стрелки: ${entry}`);
  }
  return [otherPort(piece.kind, entry)];
}

export function layoutBBox(pieces: PieceModel[]): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const piece of pieces) {
    let pMinX = Infinity;
    let pMinY = Infinity;
    let pMaxX = -Infinity;
    let pMaxY = -Infinity;
    const add = (p: Vec) => {
      pMinX = Math.min(pMinX, p.x);
      pMinY = Math.min(pMinY, p.y);
      pMaxX = Math.max(pMaxX, p.x);
      pMaxY = Math.max(pMaxY, p.y);
    };
    for (const path of localPaths(piece.kind)) {
      for (const p of path.points) add(toWorld(piece, p));
    }
    for (const port of Object.values(piece.ports)) add(port);
    // Площадка переезда и боковые фермы моста шире полотна.
    const pad =
      piece.kind === 'level'
        ? 88
        : piece.kind === 'bridge'
          ? 54
          : MM.trackWidth / 2 + 10;
    if (Number.isFinite(pMinX)) {
      minX = Math.min(minX, pMinX - pad);
      minY = Math.min(minY, pMinY - pad);
      maxX = Math.max(maxX, pMaxX + pad);
      maxY = Math.max(maxY, pMaxY + pad);
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: -200, minY: -200, maxX: 200, maxY: 200 };
  }
  return { minX, minY, maxX, maxY };
}

/** Расстояние между двумя отрезками. */
function segmentDistance(a1: Vec, a2: Vec, b1: Vec, b2: Vec): number {
  const d = (p: Vec, q: Vec, r: Vec) => {
    const vx = q.x - p.x;
    const vy = q.y - p.y;
    const wx = r.x - p.x;
    const wy = r.y - p.y;
    const len2 = vx * vx + vy * vy;
    if (len2 === 0) return Math.hypot(wx, wy);
    const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / len2));
    return Math.hypot(wx - vx * t, wy - vy * t);
  };
  return Math.min(
    d(a1, a2, b1),
    d(a1, a2, b2),
    d(b1, b2, a1),
    d(b1, b2, a2),
  );
}

function polylineDistance(a: Vec[], b: Vec[]): number {
  let best = Infinity;
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) {
      const d = segmentDistance(a[i - 1], a[i], b[j - 1], b[j]);
      if (d < best) best = d;
    }
  }
  return best;
}

function polylineCloserThan(a: Vec[], b: Vec[], limit: number): boolean {
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) {
      if (segmentDistance(a[i - 1], a[i], b[j - 1], b[j]) < limit) return true;
    }
  }
  return false;
}

function pointsBBox(points: Vec[]): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function boxesApart(a: BBox, b: BBox, limit: number): boolean {
  return (
    a.maxX + limit < b.minX ||
    b.maxX + limit < a.minX ||
    a.maxY + limit < b.minY ||
    b.maxY + limit < a.minY
  );
}

/** Быстрая проверка столкновений: выходит на первом же сближении. */
export function hasCollisions(
  pieces: PieceModel[],
  joints: Joint[],
  limit = CLEARANCE_LIMIT,
): boolean {
  const lines = pieces.map(centerlines);
  const hasWidePiece = pieces.some((p) => p.kind === 'level');
  const boxes = lines.map((paths) => {
    const all = paths.flat();
    const b = pointsBBox(all);
    // У переезда широкая площадка: держим больший запас для всех bbox,
    // чтобы не отсечь потенциально конфликтующую пару.
    const pad = hasWidePiece ? 100 : limit;
    return {
      minX: b.minX - pad,
      minY: b.minY - pad,
      maxX: b.maxX + pad,
      maxY: b.maxY + pad,
    };
  });
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      if (piecesTouch(i, j, joints)) continue;
      if (boxesApart(boxes[i], boxes[j], 0)) continue;
      const pairLimit =
        pieces[i].kind === 'level' || pieces[j].kind === 'level'
          ? 100
          : limit;
      for (const a of lines[i]) {
        for (const b of lines[j]) {
          if (polylineCloserThan(a, b, pairLimit)) return true;
        }
      }
    }
  }
  return false;
}

/** Осевые линии детали (у стрелки — обе ветки). */
function centerlines(piece: PieceModel): Vec[][] {
  return localPaths(piece.kind).map((path) =>
    path.points.map((p) => toWorld(piece, p)),
  );
}

function piecesTouch(a: number, b: number, joints: Joint[]): boolean {
  return joints.some(
    (j) =>
      (j.a.piece === a && j.b.piece === b) ||
      (j.a.piece === b && j.b.piece === a),
  );
}

/** Проверяет, что рельсы не наезжают друг на друга. */
export function minimumClearance(
  pieces: PieceModel[],
  joints: Joint[],
): number {
  let best = Infinity;
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      if (piecesTouch(i, j, joints)) continue;
      for (const a of centerlines(pieces[i])) {
        for (const b of centerlines(pieces[j])) {
          const d = polylineDistance(a, b);
          if (d < best) best = d;
        }
      }
    }
  }
  return best;
}

export interface DirectedState {
  piece: number;
  entry: string;
}

const keyOf = (state: DirectedState) => `${state.piece}:${state.entry}`;

function partnerOf(
  port: PortRef,
  joints: Joint[],
): PortRef | undefined {
  for (const j of joints) {
    if (j.a.piece === port.piece && j.a.port === port.port) return j.b;
    if (j.b.piece === port.piece && j.b.port === port.port) return j.a;
  }
  return undefined;
}

function outgoing(
  state: DirectedState,
  pieces: PieceModel[],
  joints: Joint[],
): { next: DirectedState; exit: string }[] {
  const piece = pieces[state.piece];
  const exits = traversalOptions(piece, state.entry);
  const result: { next: DirectedState; exit: string }[] = [];
  for (const exit of exits) {
    const mate = partnerOf({ piece: piece.id, port: exit }, joints);
    if (!mate) continue;
    result.push({
      exit,
      next: { piece: mate.piece, entry: mate.port },
    });
  }
  return result;
}

function stronglyConnected(
  start: DirectedState,
  pieces: PieceModel[],
  joints: Joint[],
): { ok: boolean; reachable: Set<string> } {
  const seen = new Set<string>();
  const stack = [start];
  const graph = new Map<string, string[]>();
  while (stack.length) {
    const state = stack.pop()!;
    const k = keyOf(state);
    if (seen.has(k)) continue;
    seen.add(k);
    const nexts = outgoing(state, pieces, joints);
    graph.set(
      k,
      nexts.map((n) => keyOf(n.next)),
    );
    for (const n of nexts) {
      if (!seen.has(keyOf(n.next))) stack.push(n.next);
    }
  }
  // Обратный граф по достижимым состояниям.
  const reverse = new Map<string, string[]>();
  for (const k of seen) reverse.set(k, []);
  for (const [k, list] of graph) {
    for (const n of list) {
      if (seen.has(n)) reverse.get(n)!.push(k);
    }
  }
  const backSeen = new Set<string>();
  const backStack = [keyOf(start)];
  while (backStack.length) {
    const k = backStack.pop()!;
    if (backSeen.has(k)) continue;
    backSeen.add(k);
    for (const prev of reverse.get(k) ?? []) {
      if (!backSeen.has(prev)) backStack.push(prev);
    }
  }
  return { ok: backSeen.size === seen.size, reachable: seen };
}

/** Два переезда встык физически не соединяются: их площадки перекрываются. */
export function hasLevelConflict(
  pieces: PieceModel[],
  joints: Joint[],
): boolean {
  return joints.some(
    (j) =>
      pieces[j.a.piece]?.kind === 'level' &&
      pieces[j.b.piece]?.kind === 'level',
  );
}

export function checkLayout(
  pieces: PieceModel[],
  joints: Joint[],
  start: DirectedState,
): LayoutCheck {
  const reasons: string[] = [];
  if (pieces.length < 3) reasons.push('Слишком мало деталей');
  if (hasLevelConflict(pieces, joints)) {
    reasons.push('Два переезда стоят встык — так они не соединяются');
  }

  const connected = new Set<number>();
  for (const j of joints) {
    connected.add(j.a.piece);
    connected.add(j.b.piece);
  }
  if (connected.size !== pieces.length) {
    reasons.push('Есть детали без соединений');
  }

  // Каждый порт должен быть соединён ровно один раз.
  const used = new Map<string, number>();
  for (const j of joints) {
    for (const ref of [j.a, j.b]) {
      const k = `${ref.piece}.${ref.port}`;
      used.set(k, (used.get(k) ?? 0) + 1);
    }
  }
  for (const piece of pieces) {
    for (const portId of Object.keys(piece.ports)) {
      const k = `${piece.id}.${portId}`;
      if ((used.get(k) ?? 0) !== 1) {
        reasons.push(`Порт ${k} не соединён`);
      }
    }
  }

  if (hasCollisions(pieces, joints)) {
    reasons.push('Рельсы слишком близко друг к другу');
  }

  const scc = stronglyConnected(start, pieces, joints);
  if (!scc.ok) {
    reasons.push('Из части трека поезд не сможет вернуться');
  }
  const covered = new Set<number>();
  for (const k of scc.reachable) {
    const id = Number(k.split(':')[0]);
    covered.add(id);
  }
  if (covered.size !== pieces.length) {
    reasons.push('Не все детали достижимы для поезда');
  }

  // Маршрут: на каждой стрелке выбираем менее использованное плечо.
  const usedTraversal = new Map<string, number>();
  const usedPiece = new Set<number>();
  const route: Traversal[] = [];
  let state = start;
  let laps = 0;
  const maxSteps = pieces.length * 8;
  for (let step = 0; step < maxSteps; step++) {
    const options = outgoing(state, pieces, joints);
    if (!options.length) break;
    let chosen = options[0];
    if (options.length > 1) {
      chosen = options.reduce((best, cur) => {
        const bk = `${state.piece}:${state.entry}>${best.exit}`;
        const ck = `${state.piece}:${state.entry}>${cur.exit}`;
        return (usedTraversal.get(ck) ?? 0) < (usedTraversal.get(bk) ?? 0)
          ? cur
          : best;
      }, options[0]);
    }
    const tk = `${state.piece}:${state.entry}>${chosen.exit}`;
    usedTraversal.set(tk, (usedTraversal.get(tk) ?? 0) + 1);
    usedPiece.add(state.piece);
    route.push({ piece: state.piece, from: state.entry, to: chosen.exit });
    if (chosen.next.piece === start.piece && chosen.next.entry === start.entry) {
      laps += 1;
    }
    state = chosen.next;
    if (usedPiece.size === pieces.length && laps >= 1) break;
  }

  if (usedPiece.size !== pieces.length) {
    reasons.push('Не удалось построить маршрут по всем деталям');
  }

  const routePoints: Vec[] = [];
  for (const tr of route) {
    const piece = pieces[tr.piece];
    const path = localPaths(piece.kind).find(
      (p) => p.from === tr.from && p.to === tr.to,
    );
    if (!path) continue;
    for (const p of path.points) {
      const w = toWorld(piece, p);
      if (
        !routePoints.length ||
        distance(routePoints[routePoints.length - 1], w) > 0.01
      ) {
        routePoints.push(w);
      }
    }
  }
  let routeLength = 0;
  for (let i = 1; i < routePoints.length; i++) {
    routeLength += distance(routePoints[i - 1], routePoints[i]);
  }

  return {
    ok: reasons.length === 0,
    reasons,
    bbox: layoutBBox(pieces),
    lapsToCover: Math.max(1, laps),
    route,
    routePoints,
    routeLength,
  };
}

/**
 * Каноническая подпись формы: одинакова для повёрнутого, сдвинутого и
 * отражённого трека. Нормируем все детали в систему каждой детали и берём
 * лексикографически минимальный вариант. Так «один и тот же овал, повёрнутый
 * иначе» получает одинаковый отпечаток.
 */
export function layoutFingerprint(pieces: PieceModel[]): string {
  if (!pieces.length) return '';
  const signature = (origin: PieceModel, mirror: boolean): string => {
    const rows = pieces.map((p) => {
      const rel = rotate(p.x - origin.x, p.y - origin.y, -origin.heading);
      const x = mirror ? -rel.x : rel.x;
      const h = normDeg(p.heading - origin.heading);
      return [
        p.kind,
        Math.round(x),
        Math.round(rel.y),
        Math.round((mirror ? normDeg(-h) : h) / 5) * 5,
      ].join(':');
    });
    return rows.sort().join('|');
  };
  let best = '';
  for (const origin of pieces) {
    const a = signature(origin, false);
    if (!best || a < best) best = a;
    const b = signature(origin, true);
    if (b < best) best = b;
  }
  return best;
}

export function nameKeyForLayout(
  pieces: PieceModel[],
  bbox: BBox,
  laps: number,
): LayoutNameKey {
  const counts = { straight: 0, curve: 0, switch: 0, level: 0, bridge: 0 };
  for (const p of pieces) counts[p.kind] += 1;
  const w = bbox.maxX - bbox.minX;
  const h = bbox.maxY - bbox.minY;
  const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h));
  if (counts.bridge > 0) {
    if (counts.switch >= 2) return 'bridgePassingLoop';
    return 'bridgeLoop';
  }
  if (counts.switch >= 2 && counts.curve >= 20 && counts.straight === 0) {
    return 'doubleLoop';
  }
  if (counts.switch >= 2) {
    return counts.switch >= 4 ? 'doublePassingLoop' : 'passingLoop';
  }
  if (counts.curve === 12 && counts.straight + counts.level === 0) {
    return 'circle';
  }
  if (aspect > 1.9) return laps > 1 ? 'longLoop' : 'stadium';
  if (counts.curve > 16) return 'field';
  return 'oval';
}

/**
 * Переводит деталь в набор мировых поз для отрисовки.
 * (Понадобится рендереру и экспорту.)
 */
export function piecePortPose(
  piece: PieceModel,
  port: string,
): Pose {
  return (
    piece.ports[port] ??
    worldPort(piece.kind, piece, port)
  );
}

export const KIND_LABELS: Record<PartKind, string> = {
  straight: PARTS.straight.label,
  curve: PARTS.curve.label,
  switch: PARTS.switch.label,
  level: PARTS.level.label,
  bridge: PARTS.bridge.label,
};
