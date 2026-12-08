import { LayoutBuilder } from './builder';
import { checkLayout, hasCollisions } from './verify';
import { aStarPath, stepPose, type Step } from './astar';
import { localPaths, toWorld } from './geometry';
import type { Counts, Inventory, Joint, PieceModel, PortRef } from './types';

/** Реальный шаг matching-поиска: что уже собрано и какие порты открыты. */
export interface MatchingStep {
  attempt: number;
  phase: 'seed' | 'attach' | 'close' | 'check';
  pieces: PieceModel[];
  joints: Joint[];
  open: PortRef[];
  openPorts: { x: number; y: number }[];
  used: Inventory;
  counts: Counts;
  total: number;
}

export type MatchingStepHandler = (step: MatchingStep) => void;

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
  /** С какого порта начинается проверка маршрута. */
  startEntry: 'a' | 'stem';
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

function stepOf(
  b: LayoutBuilder,
  open: PortRef[],
  used: Inventory,
  attempt: number,
  phase: MatchingStep['phase'],
): MatchingStep {
  const c = counts(b.pieces);
  return {
    attempt,
    phase,
    pieces: b.pieces.slice(),
    joints: b.joints.slice(),
    open: open.map((o) => ({ ...o })),
    openPorts: open.map((o) => {
      const p = b.portPose(o);
      return { x: p.x, y: p.y };
    }),
    used: { ...used },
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

function matching(
  b: LayoutBuilder,
  open: PortRef[],
  used: Inventory,
  inv: Inventory,
  deadline: number,
  depth = 0,
  debug = false,
  attempt = 0,
  onStep?: MatchingStepHandler,
  start: { piece: number; entry: string } = { piece: 0, entry: 'a' },
): boolean {
  if (Date.now() > deadline) return false;
  if (open.length === 0) {
    const ok = checkLayout(b.pieces, b.joints, start).ok;
    if (debug) console.log('complete check', ok);
    if (ok && onStep) onStep(stepOf(b, [], used, attempt, 'check'));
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
      deadline,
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
      const nextOpen = res.open.filter(
        (o) => !(o.piece === B.piece && o.port === B.port),
      );
      if (onStep) onStep(stepOf(b, nextOpen, res.used, attempt, 'close'));
      if (
        matching(
          b,
          nextOpen,
          res.used,
          inv,
          deadline,
          depth + 1,
          debug,
          attempt,
          onStep,
          start,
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

function greedyMatching(
  b: LayoutBuilder,
  startOpen: PortRef[],
  startUsed: Inventory,
  inv: Inventory,
  deadline: number,
  rng: () => number,
  attempt = 0,
  onStep?: MatchingStepHandler,
  start: { piece: number; entry: string } = { piece: 0, entry: 'a' },
): boolean {
  let open = [...startOpen];
  let used = { ...startUsed };
  while (open.length) {
    if (Date.now() > deadline) return false;
    const pairs: { a: PortRef; b: PortRef; d: number }[] = [];
    for (let i = 0; i < open.length; i++) {
      for (let j = i + 1; j < open.length; j++) {
        const pa = b.portPose(open[i]);
        const pb = b.portPose(open[j]);
        pairs.push({
          a: open[i],
          b: open[j],
          d: Math.hypot(pa.x - pb.x, pa.y - pb.y),
        });
      }
    }
    pairs.sort(
      (x, y) => x.d + rng() * 40 - (y.d + rng() * 40),
    );
    let connected = false;
    for (const pair of pairs.slice(0, 12)) {
      const pa = b.portPose(pair.a);
      const pb = b.portPose(pair.b);
      const blocked = occupancy(b, [pa, pb]);
      const path = aStarPath({
        start: pa,
        target: pb,
        blocked,
        maxCurves: inv.curve - used.curve,
        maxStraights:
          inv.straight + inv.level - used.straight - used.level,
        slop: 8,
        nodeLimit: 300000,
        deadline,
      });
      if (!path) continue;
      const pieces = b.pieces.length;
      const joints = b.joints.length;
      const res = addPath(b, open, used, inv, pair.a, path);
      if (!res) {
        b.pieces.length = pieces;
        b.joints.length = joints;
        continue;
      }
      b.connect(res.end, pair.b, true, 8);
      if (hasCollisions(b.pieces, b.joints)) {
        b.pieces.length = pieces;
        b.joints.length = joints;
        continue;
      }
      open = res.open.filter(
        (o) =>
          !(o.piece === pair.b.piece && o.port === pair.b.port),
      );
      used = res.used;
      if (onStep) onStep(stepOf(b, open, used, attempt, 'close'));
      connected = true;
      break;
    }
    if (!connected) return false;
  }
  const ok = checkLayout(b.pieces, b.joints, start).ok;
  if (ok && onStep) onStep(stepOf(b, [], used, attempt, 'check'));
  return ok;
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

function solveCrossingMatching(
  inv: Inventory,
  seed = 1,
  timeBudgetMs = 15000,
  debug = false,
  onStep?: MatchingStepHandler,
  maxOpenPorts = 8,
): MatchingSolution | null {
  if (inv.crossing < 1 || inv.switch < 2) return null;
  let state = seed >>> 0;
  const rng = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const deadline = Date.now() + timeBudgetMs;

  // Масштабы: от 1 пересечения + 2 стрелок до доступного максимума.
  // Больше 8 открытых портов не берём: на телефоне A* по 10–12 портам
  // может думать десятки секунд, а 4 стрелки уже дают полноценную сеть.
  const scales: { crossings: number; switches: number }[] = [];
  const maxCross = Math.min(3, inv.crossing);
  const maxSwitch = Math.min(8, inv.switch - (inv.switch % 2));
  for (let c = 1; c <= maxCross; c++) {
    for (let s = 2; s <= maxSwitch; s += 2) {
      const openPorts = 4 + 2 * (c - 1) + s;
      if (openPorts > maxOpenPorts) continue;
      scales.push({ crossings: c, switches: s });
    }
  }
  // Сначала крупные сети, затем меньшие как fallback.
  scales.sort(
    (a, b) =>
      b.crossings * 2 + b.switches - (a.crossings * 2 + a.switches),
  );

  // Каждому масштабу — свой кусок бюджета, чтобы после неудачи крупной
  // сети осталось время попробовать меньшую и всё-таки замкнуть трек.
  const scaleSlice = Math.max(
    600,
    Math.floor(timeBudgetMs / Math.max(1, scales.length)),
  );
  for (let attempt = 0; attempt < 30; attempt++) {
    if (Date.now() > deadline) break;
    const scale = scales[attempt % scales.length];
    const scaleDeadline = Math.min(deadline, Date.now() + scaleSlice);
    const b = new LayoutBuilder();
    const first = b.add('crossing', null, 'a');
    let open: PortRef[] = ['a', 'b', 'c', 'd'].map((port) => ({
      piece: first.id,
      port,
    }));
    const used = usedOf();
    used.crossing = 1;
    if (onStep) onStep(stepOf(b, open, used, attempt, 'seed'));
    let ok = true;

    const attachNode = (
      kind: 'switch' | 'crossing',
    ): boolean => {
      if (!open.length) return false;
      const attach = open[Math.floor(rng() * open.length)];
      const n = Math.floor(rng() * 4);
      const path: Step[] = [];
      let pose = b.portPose(attach);
      for (let i = 0; i < n; i++) {
        const k: Step = rng() < 0.5 ? 'S' : rng() < 0.5 ? 'L' : 'R';
        path.push(k);
        pose = stepPose(pose, k);
      }
      const res = addPath(b, open, used, inv, attach, path);
      if (!res) return false;
      if (kind === 'switch') {
        const piece = b.add('switch', res.end, 'stem');
        used.switch++;
        open = [
          ...res.open,
          { piece: piece.id, port: 'l' },
          { piece: piece.id, port: 'r' },
        ];
      } else {
        const piece = b.add('crossing', res.end, 'a');
        used.crossing++;
        open = [
          ...res.open,
          { piece: piece.id, port: 'b' },
          { piece: piece.id, port: 'c' },
          { piece: piece.id, port: 'd' },
        ];
      }
      if (hasCollisions(b.pieces, b.joints)) return false;
      if (onStep) onStep(stepOf(b, open, used, attempt, 'attach'));
      return true;
    };

    // Уже есть одно пересечение; добавляем остальные пересечения.
    for (let i = 1; i < scale.crossings && ok; i++) {
      ok = attachNode('crossing');
    }
    // Стрелки.
    for (let i = 0; i < scale.switches && ok; i++) {
      ok = attachNode('switch');
    }
    if (!ok) continue;
    if (open.length % 2 !== 0) continue;
    if (debug) {
      console.log(
        'scale',
        scale,
        'open',
        open.length,
        'used',
        used,
      );
    }
    const solved =
      open.length > 6
        ? greedyMatching(
            b,
            open,
            used,
            inv,
            scaleDeadline,
            rng,
            attempt,
            onStep,
          )
        : matching(
            b,
            open,
            used,
            inv,
            scaleDeadline,
            0,
            debug,
            attempt,
            onStep,
          );
    if (solved) {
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
        startEntry: 'a',
      };
    }
  }
  return null;
}

/**
 * Сеть без пересечения: начинаем с одной стрелки, пристёгиваем остальные
 * (иногда встык — стрелка сразу за стрелкой), затем A* замыкает все
 * открытые порты. Это не фиксированная форма: конкретные ветки и хорды
 * выбирает matching.
 */
function solveSwitchNetwork(
  inv: Inventory,
  seed: number,
  timeBudgetMs: number,
  onStep?: MatchingStepHandler,
  maxOpenPorts = 8,
): MatchingSolution | null {
  if (inv.switch < 2) return null;
  let state = seed >>> 0;
  const rng = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const deadline = Date.now() + timeBudgetMs;
  // Открытых портов у сети из s стрелок: 3 + (s-1) = s+2.
  // Держим тот же потолок 8, что и для crossing-matching.
  const scales = [10, 8, 6, 4, 2].filter(
    (s) =>
      s <= inv.switch &&
      s + 2 <= maxOpenPorts,
  );
  if (!scales.length) return null;
  const slice = Math.max(
    700,
    Math.floor(timeBudgetMs / scales.length),
  );

  for (let attempt = 0; attempt < 24; attempt++) {
    if (Date.now() > deadline) break;
    const scale = scales[attempt % scales.length];
    const b = new LayoutBuilder();
    const first = b.add('switch', null, 'stem');
    let open: PortRef[] = [
      { piece: first.id, port: 'stem' },
      { piece: first.id, port: 'l' },
      { piece: first.id, port: 'r' },
    ];
    const used = usedOf();
    used.switch = 1;
    if (onStep) onStep(stepOf(b, open, used, attempt, 'seed'));
    let ok = true;

    for (let i = 1; i < scale; i++) {
      if (Date.now() > deadline) {
        ok = false;
        break;
      }
      const attach = open[Math.floor(rng() * open.length)];
      // Каждый второй раз ставим стрелку встык, чтобы получать цепочки
      // «стрелка сразу за стрелкой», а не только длинные дуги.
      const direct =
        attempt === 0 ? rng() < 0.5 : attempt % 2 === 0;
      const n =
        i === 1 && direct ? 0 : Math.floor(rng() * 4);
      const path: Step[] = [];
      let pose = b.portPose(attach);
      for (let k = 0; k < n; k++) {
        const step: Step =
          rng() < 0.5 ? 'S' : rng() < 0.5 ? 'L' : 'R';
        path.push(step);
        pose = stepPose(pose, step);
      }
      const res = addPath(b, open, used, inv, attach, path);
      if (!res) {
        ok = false;
        break;
      }
      const piece = b.add('switch', res.end, 'stem');
      used.switch++;
      open = [
        ...res.open,
        { piece: piece.id, port: 'l' },
        { piece: piece.id, port: 'r' },
      ];
      if (hasCollisions(b.pieces, b.joints)) {
        ok = false;
        break;
      }
      if (onStep) onStep(stepOf(b, open, used, attempt, 'attach'));
    }
    if (!ok || open.length % 2 !== 0) continue;

    const scaleDeadline = Math.min(deadline, Date.now() + slice);
    const start = { piece: first.id, entry: 'stem' };
    const solved =
      open.length > 6
        ? greedyMatching(
            b,
            open,
            used,
            inv,
            scaleDeadline,
            rng,
            attempt,
            onStep,
            start,
          )
        : matching(
            b,
            open,
            used,
            inv,
            scaleDeadline,
            0,
            false,
            attempt,
            onStep,
            start,
          );
    if (solved) {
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
        startEntry: 'stem',
      };
    }
  }
  return null;
}

export function solveMatching(
  inv: Inventory,
  seed = 1,
  timeBudgetMs = 15000,
  debug = false,
  onStep?: MatchingStepHandler,
  maxOpenPorts = 8,
): MatchingSolution | null {
  if (inv.switch < 2) return null;
  if (inv.crossing > 0) {
    return solveCrossingMatching(
      inv,
      seed,
      Math.max(1200, Math.floor(timeBudgetMs * 0.7)),
      debug,
      onStep,
      maxOpenPorts,
    );
  }
  return solveSwitchNetwork(
    inv,
    seed ^ 0x9e3779b9,
    Math.max(1200, timeBudgetMs),
    onStep,
    maxOpenPorts,
  );
}
