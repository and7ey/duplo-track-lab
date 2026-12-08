import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Alg } from '../src/engine/exact';
import {
  STANDARD_CATALOG,
  connectorsMate,
  pieceById,
  portById,
  validateCatalog,
} from '../src/engine/catalog';
import { ExactLayout } from '../src/engine/layout';
import {
  isClosedExact,
  sequenceExact,
  stepExact,
  pose,
} from '../src/engine/pose';
import { canonicalSequence, enumerateLoops } from '../src/engine/dfs';

describe('exact geometry engine', () => {
  it('does exact arithmetic in Q(sqrt2, sqrt3)', () => {
    const two = Alg.rat(2);
    expect(Alg.sqrt2.mul(Alg.sqrt2).equals(two)).toBe(true);
    expect(Alg.sqrt3.mul(Alg.sqrt3).equals(Alg.rat(3))).toBe(true);
    const sum = Alg.sqrt2.add(Alg.sqrt3);
    expect(
      sum.mul(sum).equals(Alg.rat(5).add(Alg.sqrt6.mul(two))),
    ).toBe(true);
  });

  it('has an exact catalogue with ports, heights and connector kinds', () => {
    expect(validateCatalog(STANDARD_CATALOG)).toEqual([]);
    const crossing = pieceById(STANDARD_CATALOG, 'crossing')!;
    expect(crossing.ports.length).toBe(4);
    expect(crossing.routes.map((r) => `${r.from}-${r.to}`)).toEqual([
      'a-b',
      'b-a',
      'c-d',
      'd-c',
    ]);
    const ramp = pieceById(STANDARD_CATALOG, 'ramp')!;
    const span = pieceById(STANDARD_CATALOG, 'span')!;
    const straight = pieceById(STANDARD_CATALOG, 'straight')!;
    expect(portById(straight, 'b')!.x.equals(Alg.rat(128))).toBe(true);
    expect(portById(ramp, 'high')!.z.equals(Alg.rat(288, 5))).toBe(true);
    expect(portById(span, 'crest')!.z.equals(Alg.rat(96, 5))).toBe(true);
    expect(portById(span, 'crest')!.kind).toBe('arch_crest');
    expect(portById(ramp, 'high')!.kind).toBe('ramp_top');
    expect(portById(span, 'foot')!.kind).toBe('arch_foot');
    expect(connectorsMate('ramp_top', 'arch_foot')).toBe(true);
    expect(connectorsMate('track', 'ramp_top')).toBe(false);
  });

  it('closes a circle exactly and rejects 11/13 curves', () => {
    for (const n of [11, 13]) {
      expect(isClosedExact('L'.repeat(n))).toBe(false);
    }
    const circle = sequenceExact('L'.repeat(12));
    expect(circle.x.isZero()).toBe(true);
    expect(circle.y.isZero()).toBe(true);
    expect(circle.h).toBe(0);
    expect(isClosedExact('L'.repeat(12))).toBe(true);
    expect(isClosedExact('SLLLLLLSLLLLLL')).toBe(true);
  });

  it('attaches twelve curves with exact joints', () => {
    const layout = new ExactLayout();
    const curve = pieceById(STANDARD_CATALOG, 'curve')!;
    const first = layout.place(curve, Alg.zero, Alg.zero, Alg.zero, 0);
    let last = first;
    for (let i = 1; i < 12; i++) {
      const next = layout.attach(
        curve,
        'a',
        layout.port(last.id, 'b'),
        'track',
        { piece: last.id, port: 'b' },
      );
      last = next;
    }
    layout.connect(
      { piece: last.id, port: 'b' },
      { piece: first.id, port: 'a' },
    );
    expect(layout.pieces.length).toBe(12);
    expect(layout.joints.length).toBe(12);
    expect(layout.isFullyConnected()).toBe(true);
    expect(layout.openPorts()).toEqual([]);
  });

  it('enumerates only exact closed loops', () => {
    const r12 = enumerateLoops(12);
    expect(r12.loops.size).toBe(1);
    expect([...r12.loops.values()][0]).toBe('LLLLLLLLLLLL');

    const r16 = enumerateLoops(16);
    expect(r16.loops.size).toBeGreaterThanOrEqual(5);
    for (const seq of r16.loops.values()) {
      expect(isClosedExact(seq)).toBe(true);
    }
    const canonical = canonicalSequence('SLLLLLLSLLLLLL');
    expect(canonicalSequence(canonical)).toBe(canonical);
  });

  it('validates the 239 precomputed loops exactly', () => {
    const data = JSON.parse(
      readFileSync('public/closed-loops.json', 'utf8'),
    ) as { loops: { seq: string }[] };
    expect(data.loops.length).toBe(239);
    for (const loop of data.loops) {
      expect(isClosedExact(loop.seq)).toBe(true);
    }
  });

  it('steps exact poses through a switch arm', () => {
    const p = pose(Alg.zero, Alg.zero, Alg.zero, 0);
    const right = stepExact(p, 'R');
    expect(right.h).toBe(22);
    expect(right.x.toNumber()).toBeCloseTo(128, 9);
    expect(right.y.toNumber()).toBeCloseTo(-34.2975, 3);
  });
});
