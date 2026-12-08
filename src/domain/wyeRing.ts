import { LayoutBuilder, countPieces } from './builder';
import {
  MM,
  rotate,
  normDeg,
  placementFromPort,
  worldPort,
  type Pose,
} from './geometry';
import {
  checkLayout,
  hasCollisions,
  layoutFingerprint,
} from './verify';
import type {
  Counts,
  Inventory,
  PieceModel,
  PortRef,
} from './types';
import type { WyeSolution } from './wyeTree';

/**
 * Кольцевые сети из трёхходовых развязок.
 *
 * В отличие от дерева, здесь развязки стоят по кругу и соединены
 * симметричными боковыми модулями. Свободные стебли либо замыкаются
 * наружными хордами (для шестиугольника), либо уходят в небольшие
 * ветки-петли. Получаются треугольник, квадрат и шестиугольная сетка
 * с хордами — многосвязный граф, а не «дерево с кольцами на концах».
 *
 * Геометрия: три стебля развязки образуют равносторонний треугольник
 * со стороной 256 мм и смотрят наружу через 120°. Кольцо строится
 * поворотом одной развязки на 360°/N вокруг центра; боковой модуль
 * подобран так, чтобы стыки сходились без натяга.
 */

const W = MM.straight * Math.sqrt(3);
const STEMS = [
  { x: 0, y: 0, h: 180 },
  { x: W, y: MM.straight, h: 60 },
  { x: W, y: -MM.straight, h: 300 },
] as const;

const RAD = Math.PI / 180;
const BALLOON_CURVES = 10;

interface RingSpec {
  n: number;
  /** Последовательность бокового модуля: S — прямая, L/R — кривая. */
  seq: string;
  /** Стартовый и конечный стебли развязки. */
  si: number;
  ei: number;
  /** Модуль наружной хорды для шестиугольника. */
  outer?: string;
}

const SPECS: RingSpec[] = [
  { n: 3, seq: 'SSSSSLL', si: 0, ei: 2 },
  { n: 4, seq: 'SSSSSL', si: 0, ei: 2 },
  { n: 6, seq: '', si: 0, ei: 2, outer: 'LLLLLLLL' },
  { n: 6, seq: 'S', si: 0, ei: 2, outer: 'LLLLSLLLL' },
];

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

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function rotatePose(p: Pose, c: { x: number; y: number }, deg: number): Pose {
  const r = rotate(p.x - c.x, p.y - c.y, deg);
  return { x: c.x + r.x, y: c.y + r.y, h: normDeg(p.h + deg) };
}

function wyeOrigin(idx: number, target: Pose) {
  const h = normDeg(target.h - STEMS[idx].h);
  const off = rotate(STEMS[idx].x, STEMS[idx].y, h);
  return { x: target.x - off.x, y: target.y - off.y, h };
}

function stemPose(
  origin: { x: number; y: number; h: number },
  idx: number,
): Pose {
  const r = rotate(STEMS[idx].x, STEMS[idx].y, origin.h);
  return {
    x: origin.x + r.x,
    y: origin.y + r.y,
    h: normDeg(STEMS[idx].h + origin.h),
  };
}

function stepPose(cursor: Pose, ch: string): Pose {
  const kind = ch === 'S' ? 'straight' : 'curve';
  const entry = ch === 'R' ? 'b' : 'a';
  const placed = placementFromPort(kind, entry, cursor);
  return worldPort(kind, placed, ch === 'R' ? 'a' : 'b');
}

function placeWye(
  b: LayoutBuilder,
  x: number,
  y: number,
  h: number,
): PortRef[] {
  const bp = rotate(W, MM.straight, h);
  const cp = rotate(W, -MM.straight, h);
  const a = b.addAt('switch', x, y, h);
  const bb = b.addAt('switch', x + bp.x, y + bp.y, h + 240);
  const cc = b.addAt('switch', x + cp.x, y + cp.y, h + 120);
  b.connect({ piece: a.id, port: 'l' }, { piece: bb.id, port: 'r' });
  b.connect({ piece: a.id, port: 'r' }, { piece: cc.id, port: 'l' });
  b.connect({ piece: bb.id, port: 'l' }, { piece: cc.id, port: 'r' });
  return [
    { piece: a.id, port: 'stem' },
    { piece: bb.id, port: 'stem' },
    { piece: cc.id, port: 'stem' },
  ];
}

function addSeq(b: LayoutBuilder, start: PortRef, seq: string): PortRef {
  let cur = start;
  for (const ch of seq) {
    if (ch === 'S') {
      const p = b.add('straight', cur, 'a');
      cur = { piece: p.id, port: 'b' };
    } else {
      const entry = ch === 'R' ? 'b' : 'a';
      const p = b.add('curve', cur, entry);
      cur = { piece: p.id, port: ch === 'R' ? 'a' : 'b' };
    }
  }
  return cur;
}

function addBalloon(b: LayoutBuilder, wye: PortRef[]): void {
  let cur = wye[1];
  for (let i = 0; i < BALLOON_CURVES; i++) {
    const p = b.add('curve', cur, 'b');
    cur = { piece: p.id, port: 'a' };
  }
  b.connect(cur, wye[2]);
}

/** Ветка от свободного стебля: wye + (петля или два ребёнка). */
function addBranch(
  b: LayoutBuilder,
  free: PortRef,
  k: number,
  internal: boolean,
  rng: () => number,
): void {
  const p = b.portPose(free);
  const rad = p.h * RAD;
  const q = {
    x: p.x + k * MM.straight * Math.cos(rad),
    y: p.y + k * MM.straight * Math.sin(rad),
  };
  let end = free;
  for (let i = 0; i < k; i++) {
    const piece = b.add('straight', end, 'a');
    end = { piece: piece.id, port: 'b' };
  }
  const wye = placeWye(b, q.x, q.y, p.h);
  b.connect(end, wye[0]);
  if (!internal) {
    addBalloon(b, wye);
    return;
  }
  const k2 = randInt(rng, 2, 4);
  addBranch(b, wye[1], k2, false, rng);
  addBranch(b, wye[2], k2, false, rng);
}

function ringFrame(spec: RingSpec) {
  let end: Pose = { x: 0, y: 0, h: 0 };
  for (const ch of spec.seq) end = stepPose(end, ch);
  const origin0 = wyeOrigin(spec.si, { x: 0, y: 0, h: 0 });
  const q0 = stemPose(origin0, spec.ei);
  for (const sign of [1, -1]) {
    const theta = sign * (360 / spec.n);
    const diff = Math.abs(
      normDeg(normDeg(q0.h + theta) - normDeg(end.h - 180)),
    );
    if (diff > 0.01 && Math.abs(diff - 360) > 0.01) continue;
    const c = Math.cos(theta * RAD);
    const s = Math.sin(theta * RAD);
    const det = 2 - 2 * c;
    if (Math.abs(det) < 1e-9) continue;
    const rx = c * q0.x - s * q0.y;
    const ry = s * q0.x + c * q0.y;
    const dx = end.x - rx;
    const dy = end.y - ry;
    const center = {
      x: ((1 - c) * dx - s * dy) / det,
      y: (s * dx + (1 - c) * dy) / det,
    };
    return { origin0, center, theta };
  }
  return null;
}

function applyLevels(
  b: LayoutBuilder,
  inv: Inventory,
  rng: () => number,
): boolean {
  if (inv.level <= 0) return true;
  const straight = b.pieces.filter((p) => p.kind === 'straight');
  for (let i = straight.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [straight[i], straight[j]] = [straight[j], straight[i]];
  }
  let used = 0;
  for (const piece of straight) {
    if (used >= inv.level) break;
    if (piece.kind !== 'straight') continue;
    // Не ставим переезд встык к другому переезду.
    const neighborIsLevel = b.joints.some(
      (j) =>
        (j.a.piece === piece.id || j.b.piece === piece.id) &&
        (b.pieces[j.a.piece]?.kind === 'level' ||
          b.pieces[j.b.piece]?.kind === 'level'),
    );
    if (neighborIsLevel) continue;
    piece.kind = 'level';
    used++;
  }
  return true;
}

function countsOf(pieces: PieceModel[]): Counts {
  return countPieces(pieces);
}

function exceeds(counts: Counts, inv: Inventory): boolean {
  return (
    counts.curve > inv.curve ||
    counts.straight > inv.straight ||
    counts.switch > inv.switch ||
    counts.level > inv.level ||
    counts.crossing > inv.crossing ||
    counts.bridge > inv.bridge
  );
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

function buildRing(
  inv: Inventory,
  spec: RingSpec,
  seed: number,
  chords: number,
): WyeSolution | null {
  const frame = ringFrame(spec);
  if (!frame) return null;
  const rng = makeRng(seed);
  const b = new LayoutBuilder();
  const roots: PortRef[][] = [];
  for (let i = 0; i < spec.n; i++) {
    const o = rotatePose(
      { x: frame.origin0.x, y: frame.origin0.y, h: frame.origin0.h },
      frame.center,
      i * frame.theta,
    );
    roots.push(placeWye(b, o.x, o.y, o.h));
  }
  for (let i = 0; i < spec.n; i++) {
    const cur = addSeq(b, roots[i][spec.si], spec.seq);
    const target = roots[(i + 1) % spec.n][spec.ei];
    b.connect(cur, target);
  }

  const unused = STEMS.map((_, i) => i).find(
    (i) => i !== spec.si && i !== spec.ei,
  )!;
  const usedFree = new Set<number>();
  if (spec.outer) {
    const pairs: [number, number][] = [
      [0, 1],
      [2, 3],
      [4, 5],
    ];
    for (let c = 0; c < chords && c < pairs.length; c++) {
      const [i, j] = pairs[c];
      const cur = addSeq(b, roots[i][unused], spec.outer);
      b.connect(cur, roots[j][unused]);
      usedFree.add(i);
      usedFree.add(j);
    }
  }
  for (let i = 0; i < spec.n; i++) {
    if (usedFree.has(i)) continue;
    // Часть веток делаем внутренними, если хватает кривых и стрелок.
    const wantInternal = rng() < 0.35;
    const curvesBefore = b.pieces.filter((p) => p.kind === 'curve').length;
    const switchesBefore = b.pieces.filter((p) => p.kind === 'switch').length;
    const internal =
      wantInternal &&
      curvesBefore + 10 <= inv.curve &&
      switchesBefore + 6 <= inv.switch;
    addBranch(b, roots[i][unused], randInt(rng, 2, 5), internal, rng);
  }

  applyLevels(b, inv, rng);
  const check = checkLayout(b.pieces, b.joints, { piece: 0, entry: 'stem' });
  if (!check.ok) return null;
  if (hasCollisions(b.pieces, b.joints)) return null;
  const counts = countsOf(b.pieces);
  if (exceeds(counts, inv)) return null;

  return {
    pieces: b.pieces,
    joints: b.joints,
    counts,
    total: totalOf(counts),
    fingerprint: layoutFingerprint(b.pieces),
    check,
    wyes: counts.switch / 3,
    balloons: Math.round(counts.curve / BALLOON_CURVES),
    mode: `ring${spec.n}${chords ? `-${chords}` : ''}`,
    builds: 1,
  };
}

/** Подбирает несколько кольцевых сетей под инвентарь. */
export function solveRingGraph(
  inv: Inventory,
  seed = 1,
  timeBudgetMs = 2500,
): WyeSolution[] {
  if (inv.switch < 18) return [];
  const deadline = Date.now() + timeBudgetMs;
  const out: WyeSolution[] = [];
  const seen = new Set<string>();
  let attempt = 0;
  while (Date.now() <= deadline && out.length < 4) {
    attempt++;
    for (const spec of SPECS) {
      if (Date.now() > deadline) return out;
      const maxChords = spec.outer ? 3 : 0;
      for (let chords = maxChords; chords >= (spec.outer ? 1 : 0); chords--) {
        for (let variant = 0; variant < 2; variant++) {
          const solution = buildRing(
            inv,
            spec,
            seed + attempt * 7919 + spec.n * 1009 + chords * 31 + variant,
            chords,
          );
          if (!solution) continue;
          if (seen.has(solution.fingerprint)) continue;
          seen.add(solution.fingerprint);
          out.push(solution);
          if (out.length >= 4 || Date.now() > deadline) return out;
        }
      }
    }
    if (attempt > 20) break;
  }
  return out;
}
