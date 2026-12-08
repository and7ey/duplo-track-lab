import { Alg, ROTATIONS, normHeading } from './exact';

export interface ExactPose {
  x: Alg;
  y: Alg;
  z: Alg;
  /** 0..23, шаг 15°. */
  h: number;
}

export const pose = (x: Alg, y: Alg, z: Alg, h: number): ExactPose => ({
  x,
  y,
  z,
  h: normHeading(h),
});

export function rotateVector(x: Alg, y: Alg, step: number): { x: Alg; y: Alg } {
  const r = ROTATIONS[normHeading(step)];
  return {
    x: r.cos.mul(x).sub(r.sin.mul(y)),
    y: r.sin.mul(x).add(r.cos.mul(y)),
  };
}

export function localToWorld(
  base: ExactPose,
  local: { x: Alg; y: Alg; z: Alg; h: number },
): ExactPose {
  const r = rotateVector(local.x, local.y, base.h);
  return {
    x: base.x.add(r.x),
    y: base.y.add(r.y),
    z: base.z.add(local.z),
    h: normHeading(local.h + base.h),
  };
}

export function samePose(a: ExactPose, b: ExactPose): boolean {
  return (
    a.x.equals(b.x) &&
    a.y.equals(b.y) &&
    a.z.equals(b.z) &&
    normHeading(a.h) === normHeading(b.h)
  );
}

/** Соединяемые порты: позиция совпадает, направления противоположны. */
export function matingPose(a: ExactPose, b: ExactPose): boolean {
  return (
    a.x.equals(b.x) &&
    a.y.equals(b.y) &&
    a.z.equals(b.z) &&
    normHeading(a.h + 12) === normHeading(b.h)
  );
}

export function curveLateral(): Alg {
  // 256 - 128√3
  return Alg.rat(256).sub(Alg.rat(128).mul(Alg.sqrt3));
}

export function stepExact(p: ExactPose, ch: 'S' | 'L' | 'R'): ExactPose {
  if (ch === 'S') {
    const d = rotateVector(Alg.rat(128), Alg.zero, p.h);
    return { x: p.x.add(d.x), y: p.y.add(d.y), z: p.z, h: p.h };
  }
  const lateral = curveLateral();
  const localY = ch === 'L' ? lateral : lateral.neg();
  const d = rotateVector(Alg.rat(128), localY, p.h);
  return {
    x: p.x.add(d.x),
    y: p.y.add(d.y),
    z: p.z,
    h: normHeading(p.h + (ch === 'L' ? 2 : -2)),
  };
}

export function sequenceExact(seq: string): ExactPose {
  let p = pose(Alg.zero, Alg.zero, Alg.zero, 0);
  for (const ch of seq) {
    if (ch !== 'S' && ch !== 'L' && ch !== 'R') {
      throw new Error(`Неизвестный шаг ${ch}`);
    }
    p = stepExact(p, ch);
  }
  return p;
}

export function isClosedExact(seq: string): boolean {
  const p = sequenceExact(seq);
  return p.x.isZero() && p.y.isZero() && p.z.isZero() && normHeading(p.h) === 0;
}
