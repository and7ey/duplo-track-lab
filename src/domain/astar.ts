import {
  MM,
  angleDiff,
  distance,
  localPaths,
  normDeg,
  rotate,
  toWorld,
  type Pose,
  type Vec,
} from './geometry';

export type Step = 'S' | 'L' | 'R';
const LAT = MM.curveLateral;
const CELL = 64;

export function stepPose(p: Pose, k: Step): Pose {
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

const cellKey = (x: number, y: number) =>
  `${Math.round(x / CELL)}:${Math.round(y / CELL)}`;

function movePoints(p: Pose, k: Step): Vec[] {
  const path =
    k === 'S'
      ? localPaths('straight')[0]
      : localPaths('curve').find(
          (x) => (k === 'R' ? x.from === 'b' : x.from === 'a'),
        )!;
  return path.points.map((pt) =>
    toWorld({ x: p.x, y: p.y, heading: p.h }, pt),
  );
}

function moveCells(p: Pose, k: Step): string[] {
  const pts = movePoints(p, k);
  const out: string[] = [];
  for (let i = 0; i < pts.length; i++) {
    out.push(cellKey(pts[i].x, pts[i].y));
    if (i > 0) {
      out.push(
        cellKey((pts[i - 1].x + pts[i].x) / 2, (pts[i - 1].y + pts[i].y) / 2),
      );
    }
  }
  return [...new Set(out)];
}

class Heap<T> {
  private items: { f: number; v: T }[] = [];
  push(f: number, v: T) {
    this.items.push({ f, v });
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].f <= this.items[i].f) break;
      [this.items[p], this.items[i]] = [this.items[i], this.items[p]];
      i = p;
    }
  }
  pop(): T | null {
    if (!this.items.length) return null;
    const top = this.items[0].v;
    const last = this.items.pop()!;
    if (this.items.length) {
      this.items[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let s = i;
        if (l < this.items.length && this.items[l].f < this.items[s].f) s = l;
        if (r < this.items.length && this.items[r].f < this.items[s].f) s = r;
        if (s === i) break;
        [this.items[s], this.items[i]] = [this.items[i], this.items[s]];
        i = s;
      }
    }
    return top;
  }
  get size() {
    return this.items.length;
  }
}

export interface AStarOptions {
  start: Pose;
  target: Pose;
  blocked: Set<string>;
  maxCurves: number;
  maxStraights: number;
  slop?: number;
  nodeLimit?: number;
  /** Абсолютный дедлайн (Date.now); поиск прерывается, чтобы не вешать UI. */
  deadline?: number;
}

export function aStarPath(opts: AStarOptions): Step[] | null {
  const slop = opts.slop ?? 8;
  const nodeLimit = opts.nodeLimit ?? 200000;
  const goalReached = (p: Pose) =>
    distance(p, opts.target) <= slop &&
    angleDiff(p.h, opts.target.h) > 179.5;
  const heuristic = (p: Pose) =>
    Math.max(
      distance(p, opts.target) / MM.straight,
      angleDiff(p.h, opts.target.h) / 30,
    );
  const key = (p: Pose) =>
    `${Math.round(p.x / 12)}:${Math.round(p.y / 12)}:${Math.round(normDeg(p.h) / 10)}`;

  if (opts.deadline && Date.now() > opts.deadline) return null;
  const heap = new Heap<{
    pose: Pose;
    g: number;
    c: number;
    s: number;
    parent: any;
    step: Step | null;
  }>();
  const startNode = {
    pose: opts.start,
    g: 0,
    c: 0,
    s: 0,
    parent: null as any,
    step: null as Step | null,
  };
  heap.push(heuristic(opts.start), startNode);
  const best = new Map<string, number>();
  let nodes = 0;
  while (heap.size) {
    const node = heap.pop()!;
    nodes++;
    if (nodes > nodeLimit) return null;
    if (
      opts.deadline &&
      (nodes & 1023) === 0 &&
      Date.now() > opts.deadline
    ) {
      return null;
    }
    if (goalReached(node.pose)) {
      const path: Step[] = [];
      let cur: any = node;
      while (cur && cur.step) {
        path.push(cur.step);
        cur = cur.parent;
      }
      return path.reverse();
    }
    const k = key(node.pose);
    if ((best.get(k) ?? Infinity) <= node.g) continue;
    best.set(k, node.g);
    for (const step of ['S', 'L', 'R'] as const) {
      if (step === 'S' && node.s >= opts.maxStraights) continue;
      if (step !== 'S' && node.c >= opts.maxCurves) continue;
      const cells = moveCells(node.pose, step);
      if (cells.some((x) => opts.blocked.has(x))) continue;
      const q = stepPose(node.pose, step);
      const g = node.g + 1;
      heap.push(heuristic(q) + g, {
        pose: q,
        g,
        c: node.c + (step === 'S' ? 0 : 1),
        s: node.s + (step === 'S' ? 1 : 0),
        parent: node,
        step,
      });
    }
  }
  return null;
}
