import { LayoutBuilder, countPieces } from './builder';
import { MM, rotate } from './geometry';
import {
  checkLayout,
  hasCollisions,
  layoutFingerprint,
} from './verify';
import { localPaths, toWorld } from './geometry';
import { aStarPath, type Step } from './astar';
import type { Counts, Inventory, PieceModel, PortRef } from './types';
import type { WyeSolution } from './wyeTree';

/**
 * Свободный рост графа из трёхходовых развязок.
 *
 * Никаких готовых семейств: есть только развязка, открытые стебли и три
 * действия — вырастить новую развязку, замкнуть два стебля петлёй или
 * соединить два разных стебля путём A*. Действия выбираются случайно,
 * поэтому топология каждый раз новая. Если действие не помещается или
 * даёт коллизию, оно откатывается и пробуется другое.
 *
 * Это и есть «без шаблонов»: генератор не знает слов «кольцо», «K4» или
 * «сетка». Он просто закрывает все порты допустимыми ходами.
 */

const W = MM.straight * Math.sqrt(3);
const CELL = 64;
const BALLOON_CURVES = 10;

interface WyeNode {
  stems: PortRef[];
  open: Set<string>;
}

const portKey = (p: PortRef) => `${p.piece}:${p.port}`;
const randInt = (rng: () => number, min: number, max: number) =>
  min + Math.floor(rng() * (max - min + 1));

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

function addBalloon(b: LayoutBuilder, wye: PortRef[]): void {
  let cur = wye[1];
  for (let i = 0; i < BALLOON_CURVES; i++) {
    const p = b.add('curve', cur, 'b');
    cur = { piece: p.id, port: 'a' };
  }
  b.connect(cur, wye[2]);
}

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
        const c = `${Math.round(p.x / CELL)}:${Math.round(p.y / CELL)}`;
        if (!near(c)) set.add(c);
      }
    }
  }
  return set;
}

function addSteps(
  b: LayoutBuilder,
  from: PortRef,
  steps: Step[],
): PortRef {
  let cur = from;
  for (const k of steps) {
    if (k === 'S') {
      const p = b.add('straight', cur, 'a');
      cur = { piece: p.id, port: 'b' };
    } else {
      const p = b.add('curve', cur, k === 'R' ? 'b' : 'a');
      cur = { piece: p.id, port: k === 'R' ? 'a' : 'b' };
    }
  }
  return cur;
}

function applyLevels(
  b: LayoutBuilder,
  inv: Inventory,
  rng: () => number,
): void {
  if (inv.level <= 0) return;
  const straight = b.pieces.filter((p) => p.kind === 'straight');
  for (let i = straight.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [straight[i], straight[j]] = [straight[j], straight[i]];
  }
  let used = 0;
  for (const piece of straight) {
    if (used >= inv.level) break;
    if (piece.kind !== 'straight') continue;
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

function usedPieces(pieces: PieceModel[]): Counts {
  return countPieces(pieces);
}

interface BuildState {
  b: LayoutBuilder;
  inv: Inventory;
  wyes: WyeNode[];
  open: PortRef[];
  rng: () => number;
  deadline: number;
  targetWyes: number;
  maxWyes: number;
  loops: number;
  bridges: number;
  chords: number;
}

function snapshot(state: BuildState) {
  return {
    pieces: state.b.pieces.length,
    joints: state.b.joints.length,
    open: state.open.slice(),
    wyes: state.wyes.map((w) => ({
      stems: w.stems,
      open: new Set(w.open),
    })),
    chords: state.chords,
  };
}

function restore(state: BuildState, snap: ReturnType<typeof snapshot>) {
  state.b.pieces.length = snap.pieces;
  state.b.joints.length = snap.joints;
  state.open = snap.open;
  state.wyes = snap.wyes;
  state.chords = snap.chords;
}

function canAfford(state: BuildState, inv: Inventory, extra: {
  switches?: number;
  curves?: number;
  straights?: number;
}): boolean {
  const counts = usedPieces(state.b.pieces);
  return (
    counts.switch + (extra.switches ?? 0) <= inv.switch &&
    counts.curve + (extra.curves ?? 0) <= inv.curve &&
    counts.straight + counts.level + (extra.straights ?? 0) <=
      inv.straight + inv.level
  );
}

function removeOpen(state: BuildState, ref: PortRef): void {
  const key = portKey(ref);
  state.open = state.open.filter((p) => portKey(p) !== key);
  for (const w of state.wyes) {
    if (w.open.delete(key)) break;
  }
}

function addWye(
  state: BuildState,
  from: PortRef | null,
  k: number,
  wantBridge = false,
): boolean {
  const snap = snapshot(state);
  const { b } = state;
  let x = 0;
  let y = 0;
  let h = 0;
  let cursor: PortRef | null = null;
  if (from) {
    const p = b.portPose(from);
    x = p.x + k * MM.straight * Math.cos((p.h * Math.PI) / 180);
    y = p.y + k * MM.straight * Math.sin((p.h * Math.PI) / 180);
    h = p.h;
    const useBridge =
      wantBridge && state.bridges < state.inv.bridge && k >= 8;
    cursor = from;
    let slot = 0;
    while (slot < k) {
      if (useBridge && slot === (k >= 9 ? 1 : 0)) {
        const bridge = b.add('bridge', cursor, 'a');
        cursor = { piece: bridge.id, port: 'b' };
        state.bridges++;
        slot += 8;
      } else {
        const piece = b.add('straight', cursor, 'a');
        cursor = { piece: piece.id, port: 'b' };
        slot++;
      }
    }
  }
  const stems = placeWye(b, x, y, h);
  if (cursor) {
    try {
      b.connect(cursor, stems[0], true, 0.1);
    } catch {
      restore(state, snap);
      return false;
    }
    removeOpen(state, from!);
  }
  state.wyes.push({
    stems,
    open: new Set([portKey(stems[1]), portKey(stems[2])]),
  });
  state.open.push(stems[1], stems[2]);
  if (hasCollisions(b.pieces, b.joints)) {
    restore(state, snap);
    return false;
  }
  return true;
}

function closeLoop(state: BuildState): boolean {
  const { b } = state;
  for (const w of state.wyes) {
    if (
      w.open.has(portKey(w.stems[1])) &&
      w.open.has(portKey(w.stems[2]))
    ) {
      if (!canAfford(state, state.inv, { curves: BALLOON_CURVES })) {
        return false;
      }
      const snap = snapshot(state);
      addBalloon(b, w.stems);
      state.loops++;
      removeOpen(state, w.stems[1]);
      removeOpen(state, w.stems[2]);
      if (hasCollisions(b.pieces, b.joints)) {
        restore(state, snap);
        continue;
      }
      return true;
    }
  }
  return false;
}

function closeChord(state: BuildState): boolean {
  const { b, open, rng } = state;
  if (open.length < 2) return false;
  // Берём пару из разных развязок; несколько попыток.
  for (let attempt = 0; attempt < 3; attempt++) {
    const i = Math.floor(rng() * open.length);
    let j = Math.floor(rng() * open.length);
    if (i === j) continue;
    const a = open[i];
    const z = open[j];
    const ownerA = state.wyes.find((w) => w.open.has(portKey(a)));
    const ownerZ = state.wyes.find((w) => w.open.has(portKey(z)));
    if (!ownerA || !ownerZ || ownerA === ownerZ) continue;
    const pa = b.portPose(a);
    const pz = b.portPose(z);
    const path = aStarPath({
      start: pa,
      target: pz,
      blocked: occupancy(b, [pa, pz]),
      maxCurves: 20,
      maxStraights: 20,
      slop: 8,
      nodeLimit: 120000,
      deadline: Math.min(state.deadline, Date.now() + 400),
    });
    if (!path) continue;
    const curveCount = path.filter((s) => s !== 'S').length;
    if (!canAfford(state, state.inv, {
      curves: curveCount,
      straights: path.length - curveCount,
    })) continue;
    const snap = snapshot(state);
    const end = addSteps(b, a, path);
    try {
      b.connect(end, z, true, 8);
    } catch {
      restore(state, snap);
      continue;
    }
    removeOpen(state, a);
    removeOpen(state, z);
    state.chords++;
    if (hasCollisions(b.pieces, b.joints)) {
      restore(state, snap);
      continue;
    }
    return true;
  }
  return false;
}

function build(
  inv: Inventory,
  seed: number,
  deadline: number,
  targetOverride?: number,
): WyeSolution | null {
  const rng = makeRng(seed);
  const b = new LayoutBuilder();
  const stems = placeWye(b, 0, 0, 0);
  const maxWyes = Math.max(4, Math.floor(inv.switch / 3));
  const targetWyes = Math.min(
    targetOverride ?? randInt(rng, 4, 7),
    maxWyes,
  );
  const state: BuildState = {
    b,
    inv,
    wyes: [
      {
        stems,
        open: new Set([
          portKey(stems[0]),
          portKey(stems[1]),
          portKey(stems[2]),
        ]),
      },
    ],
    open: [stems[0], stems[1], stems[2]],
    rng,
    deadline,
    targetWyes,
    maxWyes,
    loops: 0,
    bridges: 0,
    chords: 0,
  };
  // Фаза 1: редкое дерево. Петель пока не ставим — оставляем порты
  // для хорд, чтобы получить циклы через несколько развязок.
  let guard = 0;
  while (
    state.wyes.length < targetWyes &&
    Date.now() < deadline &&
    guard++ < 60
  ) {
    let grown = false;
    for (let attempt = 0; attempt < 12 && !grown; attempt++) {
      if (!state.open.length) break;
      const from = state.open[randInt(rng, 0, state.open.length - 1)];
      let k = randInt(rng, 3, 9);
      let wantBridge = rng() < 0.3;
      if (
        state.bridges === 0 &&
        inv.bridge > 0 &&
        rng() < 0.6 &&
        canAfford(state, inv, { switches: 3, straights: 8 })
      ) {
        k = 8;
        wantBridge = true;
      }
      if (!canAfford(state, inv, { switches: 3, straights: k })) break;
      grown = addWye(state, from, k, wantBridge);
    }
    if (!grown) break;
  }

  // Фаза 2: закрываем порты. Сначала хорды (циклы через ветки),
  // потом петли, в крайнем случае — ещё одна развязка.
  guard = 0;
  while (state.open.length > 0 && Date.now() < deadline && guard++ < 120) {
    if (state.open.length >= 4 && closeChord(state)) continue;
    if (closeLoop(state)) continue;
    if (state.open.length >= 2 && closeChord(state)) continue;
    if (state.wyes.length < maxWyes) {
      const from = state.open[randInt(rng, 0, state.open.length - 1)];
      const k = randInt(rng, 2, 6);
      if (
        canAfford(state, inv, { switches: 3, straights: k }) &&
        addWye(state, from, k, false)
      ) {
        continue;
      }
    }
    break;
  }

  if (state.open.length !== 0) return null;
  if (state.wyes.length < 4) return null;
  applyLevels(b, inv, rng);
  const check = checkLayout(b.pieces, b.joints, { piece: 0, entry: 'stem' });
  if (!check.ok) return null;
  if (hasCollisions(b.pieces, b.joints)) return null;
  const counts = usedPieces(b.pieces);
  if (exceeds(counts, inv)) return null;

  return {
    pieces: b.pieces,
    joints: b.joints,
    counts,
    total: totalOf(counts),
    fingerprint: layoutFingerprint(b.pieces),
    check,
    wyes: state.wyes.length,
    balloons: state.loops,
    mode: 'random',
    builds: 1,
  };
}

/**
 * Плотный рост: петли и хорды добавляются по ходу, а не после дерева.
 * Нужен как страховка для seed'ов, где разреженная фаза не закрывается.
 */
function buildDense(
  inv: Inventory,
  seed: number,
  deadline: number,
  targetOverride?: number,
): WyeSolution | null {
  const rng = makeRng(seed);
  const b = new LayoutBuilder();
  const stems = placeWye(b, 0, 0, 0);
  const maxWyes = Math.max(4, Math.floor(inv.switch / 3));
  const state: BuildState = {
    b,
    inv,
    wyes: [
      {
        stems,
        open: new Set([
          portKey(stems[0]),
          portKey(stems[1]),
          portKey(stems[2]),
        ]),
      },
    ],
    open: [stems[0], stems[1], stems[2]],
    rng,
    deadline,
    targetWyes: Math.min(
      targetOverride ?? randInt(rng, 4, 6),
      maxWyes,
    ),
    maxWyes,
    loops: 0,
    bridges: 0,
    chords: 0,
  };
  let guard = 0;
  while (state.open.length > 0 && Date.now() < deadline && guard++ < 80) {
    const canGrow = state.wyes.length < state.maxWyes;
    const overTarget = state.wyes.length >= state.targetWyes;
    const roll = rng();

    if (overTarget || !canGrow) {
      if (roll < 0.45 && closeLoop(state)) continue;
      if (closeChord(state)) continue;
      if (closeLoop(state)) continue;
      if (
        canGrow &&
        addWye(
          state,
          state.open[randInt(rng, 0, state.open.length - 1)],
          randInt(rng, 2, 5),
          rng() < 0.25,
        )
      ) {
        continue;
      }
      break;
    }

    if (roll < 0.28 && closeLoop(state)) continue;
    if (roll < 0.62 && closeChord(state)) continue;

    let grown = false;
    for (let attempt = 0; attempt < 8 && !grown; attempt++) {
      const from = state.open[randInt(rng, 0, state.open.length - 1)];
      let k = randInt(rng, 3, 9);
      let wantBridge = rng() < 0.3;
      if (
        state.bridges === 0 &&
        inv.bridge > 0 &&
        canAfford(state, inv, { switches: 3, straights: 8 })
      ) {
        k = 8;
        wantBridge = true;
      }
      if (!canAfford(state, inv, { switches: 3, straights: k })) break;
      grown = addWye(state, from, k, wantBridge);
    }
    if (!grown) {
      if (closeChord(state)) continue;
      if (closeLoop(state)) continue;
      break;
    }
  }

  if (state.open.length !== 0) return null;
  if (state.wyes.length < 4) return null;
  applyLevels(b, inv, rng);
  const check = checkLayout(b.pieces, b.joints, { piece: 0, entry: 'stem' });
  if (!check.ok) return null;
  if (hasCollisions(b.pieces, b.joints)) return null;
  const counts = usedPieces(b.pieces);
  if (exceeds(counts, inv)) return null;

  return {
    pieces: b.pieces,
    joints: b.joints,
    counts,
    total: totalOf(counts),
    fingerprint: layoutFingerprint(b.pieces),
    check,
    wyes: state.wyes.length,
    balloons: state.loops,
    mode: 'random',
    builds: 1,
  };
}

/** Надёжный маленький вариант: 4 развязки, три ветки-петли. */
function buildFour(
  inv: Inventory,
  seed: number,
  deadline: number,
): WyeSolution | null {
  const rng = makeRng(seed);
  const b = new LayoutBuilder();
  const root = placeWye(b, 0, 0, 0);
  const state: BuildState = {
    b,
    inv,
    wyes: [],
    open: [],
    rng,
    deadline,
    targetWyes: 4,
    maxWyes: 4,
    loops: 0,
    bridges: 0,
    chords: 0,
  };
  for (let i = 0; i < 3; i++) {
    if (Date.now() > deadline) return null;
    const k = randInt(rng, 3, 8);
    const wantBridge = rng() < 0.35 && inv.bridge > 0 && k >= 8;
    if (!canAfford(state, inv, { switches: 3, straights: k })) return null;
    if (!addWye(state, root[i], k, wantBridge)) return null;
  }
  // Три ребёнка уже имеют открытые B/C — замыкаем их петлями.
  if (!closeLoop(state)) return null;
  if (!closeLoop(state)) return null;
  if (!closeLoop(state)) return null;
  if (state.open.length !== 0) return null;
  applyLevels(b, inv, rng);
  const check = checkLayout(b.pieces, b.joints, { piece: 0, entry: 'stem' });
  if (!check.ok) return null;
  if (hasCollisions(b.pieces, b.joints)) return null;
  const counts = usedPieces(b.pieces);
  if (exceeds(counts, inv)) return null;
  return {
    pieces: b.pieces,
    joints: b.joints,
    counts,
    total: totalOf(counts),
    fingerprint: layoutFingerprint(b.pieces),
    check,
    wyes: 4,
    balloons: 3,
    mode: 'random',
    builds: 1,
  };
}

/** Несколько случайных графов, собранных свободным ростом портов. */
export function solveRandomGraph(
  inv: Inventory,
  seed = 1,
  timeBudgetMs = 4500,
): WyeSolution[] {
  if (inv.switch < 9 || inv.curve < BALLOON_CURVES) return [];
  const deadline = Date.now() + timeBudgetMs;
  const out: WyeSolution[] = [];
  const seen = new Set<string>();
  // Маленькая сеть идёт первой: она самая надёжная и гарантирует,
  // что среди вариантов будет 12 стрелок, а не только 18.
  const small = buildDense(
    inv,
    seed + 104729,
    Math.min(deadline, Date.now() + 2200),
    4,
  );
  if (small) {
    seen.add(small.fingerprint);
    out.push(small);
  } else {
    const fallback = buildFour(
      inv,
      seed + 209458,
      Math.min(deadline, Date.now() + 1200),
    );
    if (fallback) {
      seen.add(fallback.fingerprint);
      out.push(fallback);
    }
  }

  let attempt = 0;
  while (Date.now() < deadline && out.length < 4) {
    attempt++;
    const attemptSeed = seed + attempt * 7919;
    const remaining = deadline - Date.now();
    const slice = Math.min(
      deadline,
      Date.now() + Math.max(1200, Math.floor(remaining / 2)),
    );
    const sparse = attempt === 4 || attempt === 8;
    const target =
      attempt === 1 ? 4 : attempt === 2 ? 6 : attempt === 4 ? 8 : undefined;
    const solution = sparse
      ? build(inv, attemptSeed, slice, target)
      : buildDense(inv, attemptSeed, slice, target);
    if (!solution) continue;
    if (seen.has(solution.fingerprint)) continue;
    seen.add(solution.fingerprint);
    out.push({ ...solution, builds: attempt });
    if (attempt > 80) break;
  }

  // Гарантированно добавляем маленькую сеть (12 стрелок) и, если успеваем,
  // крупную (24 стрелки), чтобы соседние генерации различались размером.
  if (out.length < 4 && !out.some((s) => s.wyes === 4) && Date.now() < deadline) {
    const small = buildDense(
      inv,
      seed + 104729,
      Math.min(deadline, Date.now() + 1800),
      4,
    );
    if (small && !seen.has(small.fingerprint)) {
      seen.add(small.fingerprint);
      out.push(small);
    }
  }
  if (out.length < 4 && !out.some((s) => s.wyes === 8) && Date.now() < deadline) {
    const large = build(
      inv,
      seed + 130363,
      Math.min(deadline, Date.now() + 1800),
      8,
    );
    if (large && !seen.has(large.fingerprint)) {
      seen.add(large.fingerprint);
      out.push(large);
    }
  }
  return out;
}
