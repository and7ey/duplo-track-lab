import { describe, expect, it } from 'vitest';
import { generateLayout } from '../src/domain/generate';
import { LayoutBuilder } from '../src/domain/builder';
import {
  checkLayout,
  countBridgeOverpasses,
  layoutFingerprint,
} from '../src/domain/verify';
import { rotatePieces } from '../src/domain/transform';
import type { Inventory } from '../src/domain/types';

const inv = (partial: Partial<Inventory>): Inventory => ({
  straight: 0,
  curve: 0,
  switch: 0,
  level: 0,
  crossing: 0,
  bridge: 0,
  ...partial,
});

describe('geometry', () => {
  it('12 curves make a closed circle', () => {
    const b = new LayoutBuilder();
    const half = Array.from({ length: 6 }, () => ({
      kind: 'curve' as const,
      turn: 1 as const,
    }));
    const built = b.buildLoop([...half, ...half], []);
    expect(built.pieces).toHaveLength(12);
    expect(built.joints).toHaveLength(12);
    const check = checkLayout(built.pieces, built.joints, { piece: 0, entry: 'a' });
    expect(check.ok).toBe(true);
    expect(check.lapsToCover).toBe(1);
    const w = check.bbox.maxX - check.bbox.minX;
    const h = check.bbox.maxY - check.bbox.minY;
    // 12 curves: внешний диаметр 576 мм + запас на ширину полотна.
    expect(w).toBeGreaterThan(560);
    expect(w).toBeLessThan(680);
    expect(Math.abs(w - h)).toBeLessThan(2);
  });

  it('a 4-straight run can become a passing loop', () => {
    const b = new LayoutBuilder();
    const half = [
      ...Array.from({ length: 3 }, () => ({
        kind: 'curve' as const,
        turn: 1 as const,
      })),
      ...Array.from({ length: 4 }, () => ({ kind: 'straight' as const })),
      ...Array.from({ length: 3 }, () => ({
        kind: 'curve' as const,
        turn: 1 as const,
      })),
    ];
    const items = [...half, ...half];
    const built = b.buildLoop(items, [{ index: 3, count: 4 }]);
    expect(built.pieces).toHaveLength(22);
    expect(built.pieces.filter((p) => p.kind === 'switch')).toHaveLength(2);
    const check = checkLayout(built.pieces, built.joints, { piece: 0, entry: 'a' });
    expect(check.ok).toBe(true);
    expect(check.lapsToCover).toBeGreaterThanOrEqual(1);
  });
});

describe('generator', () => {
  it('builds an oval from 12 curves and 2 straights', () => {
    const result = generateLayout({
      inventory: inv({ curve: 12, straight: 2 }),
      fraction: 1,
      seed: 42,
      attempts: 300,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.counts.curve).toBe(12);
    expect(result.layout.counts.straight).toBe(2);
    expect(result.layout.total).toBe(14);
    expect(result.check.ok).toBe(true);
  });

  it('uses switches on a passing-loop sized box', () => {
    const result = generateLayout({
      inventory: inv({ curve: 22, straight: 3, switch: 2, level: 1 }),
      fraction: 1,
      variety: false,
      seed: 7,
      attempts: 900,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.counts.switch).toBeGreaterThan(0);
    expect(result.layout.counts.curve).toBeGreaterThanOrEqual(12);
    expect(result.layout.counts.level).toBe(1);
    expect(result.check.ok).toBe(true);
    expect(result.layout.bbox.maxX - result.layout.bbox.minX).toBeGreaterThanOrEqual(
      result.layout.bbox.maxY - result.layout.bbox.minY,
    );
  });

  it('can make a teardrop when there are no straights', () => {
    const result = generateLayout({
      inventory: inv({ curve: 20, switch: 2 }),
      fraction: 1,
      seed: 3,
      attempts: 300,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.counts.switch).toBe(2);
    expect(result.layout.counts.curve).toBe(20);
    expect(result.check.ok).toBe(true);
  });

  it('uses a bridge when there is an 8-straight run', () => {
    const result = generateLayout({
      inventory: inv({ curve: 12, straight: 10, bridge: 1 }),
      fraction: 1,
      seed: 11,
      attempts: 700,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.counts.bridge).toBe(1);
    expect(result.layout.total).toBe(26);
    expect(result.layout.pieces.some((p) => p.kind === 'bridge')).toBe(true);
    expect(result.check.ok).toBe(true);
  });

  it('does not lose the loop when a bridge is used', () => {
    const result = generateLayout({
      inventory: inv({ curve: 14, straight: 8, bridge: 1, switch: 2 }),
      fraction: 1,
      seed: 5,
      attempts: 700,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.counts.bridge).toBeLessThanOrEqual(1);
    expect(result.check.ok).toBe(true);
  });

  it('gives the same fingerprint to a rotated copy', () => {
    const b = new LayoutBuilder();
    const half = Array.from({ length: 6 }, () => ({
      kind: 'curve' as const,
      turn: 1 as const,
    }));
    const built = b.buildLoop([...half, ...half], []);
    const before = layoutFingerprint(built.pieces);
    rotatePieces(built.pieces, built.joints, 90);
    expect(layoutFingerprint(built.pieces)).toBe(before);
  });

  it('marks a repeated simple oval', () => {
    const first = generateLayout({
      inventory: inv({ curve: 12, straight: 2 }),
      fraction: 1,
      seed: 123,
      attempts: 200,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.repeated).toBe(false);
    const second = generateLayout({
      inventory: inv({ curve: 12, straight: 2 }),
      fraction: 1,
      seen: new Set([first.layout.fingerprint]),
      seenSimpleOval: true,
      seed: 456,
      attempts: 200,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.repeated).toBe(true);
    expect(second.repeatKind).toBe('simple-oval');
  });

  it('combines a bridge and a passing loop', () => {
    const inventory = inv({
      curve: 22,
      straight: 11,
      switch: 2,
      level: 1,
      bridge: 1,
    });
    for (let seed = 1; seed <= 5; seed++) {
      const result = generateLayout({
        inventory,
        fraction: 1,
        variety: false,
        seed,
        attempts: 700,
      });
      expect(result.ok, `seed ${seed}`).toBe(true);
      if (!result.ok) continue;
      expect(result.layout.counts.bridge).toBeLessThanOrEqual(1);
      expect(result.layout.counts.curve).toBeLessThanOrEqual(22);
      expect(result.check.ok, `seed ${seed} check`).toBe(true);
      expect(result.layout.bbox.maxX - result.layout.bbox.minX).toBeGreaterThan(0);
    }
  });

  it('builds a bridge over another path', () => {
    const result = generateLayout({
      inventory: inv({ curve: 18, straight: 8, bridge: 1 }),
      fraction: 1,
      seed: 21,
      attempts: 400,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.nameKey).toBe('overpass');
    expect(result.layout.counts.curve).toBe(18);
    expect(result.layout.counts.straight).toBe(8);
    expect(result.layout.counts.bridge).toBe(1);
    expect(
      countBridgeOverpasses(result.layout.pieces, result.layout.joints),
    ).toBeGreaterThanOrEqual(1);
    expect(result.check.ok).toBe(true);
  });

  it('extends the overpass sides with extra straights', () => {
    const result = generateLayout({
      inventory: inv({ curve: 18, straight: 12, bridge: 1 }),
      fraction: 1,
      seed: 22,
      attempts: 400,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.counts.curve).toBe(18);
    expect(result.layout.counts.straight).toBe(12);
    expect(result.layout.counts.bridge).toBe(1);
    expect(
      countBridgeOverpasses(result.layout.pieces, result.layout.joints),
    ).toBeGreaterThanOrEqual(1);
    expect(result.check.ok).toBe(true);
  });

  it('builds a figure eight through a 60-degree crossing', () => {
    const result = generateLayout({
      inventory: inv({ curve: 24, straight: 2, crossing: 1 }),
      fraction: 1,
      variety: false,
      seed: 41,
      attempts: 400,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.nameKey).toBe('figureEight');
    expect(result.layout.counts.crossing).toBe(1);
    expect(result.layout.counts.curve).toBe(24);
    expect(result.layout.counts.straight).toBe(2);
    expect(result.layout.flexMm).toBeGreaterThan(0);
    expect(result.check.ok).toBe(true);
  });

  it('uses four switches when 20 curves allow two passing loops', () => {
    const result = generateLayout({
      inventory: inv({
        curve: 20,
        straight: 20,
        switch: 20,
        bridge: 4,
      }),
      fraction: 1,
      variety: false,
      seed: 31,
      attempts: 700,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.counts.switch).toBe(4);
    expect(result.check.ok).toBe(true);
  });

  it('can force an overpass for a large bridge collection', () => {
    const result = generateLayout({
      inventory: inv({
        curve: 20,
        straight: 20,
        switch: 20,
        bridge: 4,
      }),
      fraction: 1,
      preferOverpass: true,
      seed: 32,
      attempts: 700,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.counts.bridge).toBeGreaterThanOrEqual(1);
    expect(
      countBridgeOverpasses(result.layout.pieces, result.layout.joints),
    ).toBeGreaterThanOrEqual(1);
    expect(['overpass', 'splitOverpass']).toContain(result.layout.nameKey);
    expect(result.check.ok).toBe(true);
  });

  it('reports missing curves for a 10882-only box', () => {
    const result = generateLayout({
      inventory: inv({ curve: 10, straight: 1, switch: 2, level: 1 }),
      fraction: 1,
      seed: 1,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.missingCurves).toBe(2);
  });

  it('builds a large track first for a big bridge collection', () => {
    const result = generateLayout({
      inventory: inv({
        curve: 20,
        straight: 20,
        switch: 20,
        bridge: 4,
      }),
      fraction: 1,
      seed: 51,
      attempts: 600,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect([
      'bridgePassingLoop',
      'splitOverpass',
      'doublePassingLoop',
      'switchWeb',
      'triangleLoop',
      'squareLoop',
      'hexLoop',
      'dodecagon',
    ]).toContain(result.layout.nameKey);
    expect(result.layout.total).toBeGreaterThan(40);
    expect(result.check.ok).toBe(true);
  });

  it('rotates to a split overpass after a large track', () => {
    const result = generateLayout({
      inventory: inv({
        curve: 20,
        straight: 20,
        switch: 20,
        bridge: 4,
      }),
      fraction: 1,
      nameKeyCounts: { bridgePassingLoop: 1 },
      maxSeenTotal: 100,
      seed: 54,
      attempts: 600,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.nameKey).toBe('splitOverpass');
    expect(result.layout.bridgeSpan).toBeGreaterThan(0);
    expect(
      countBridgeOverpasses(result.layout.pieces, result.layout.joints),
    ).toBeGreaterThanOrEqual(1);
    expect(result.check.ok).toBe(true);
  });

  it('rotates to a figure eight when the overpass was already used', () => {
    const result = generateLayout({
      inventory: inv({
        curve: 24,
        straight: 20,
        switch: 20,
        crossing: 1,
        bridge: 4,
      }),
      fraction: 1,
      nameKeyCounts: { overpass: 3, splitOverpass: 3 },
      maxSeenTotal: 100,
      seed: 52,
      attempts: 600,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.nameKey).toBe('figureEight');
    expect(result.layout.counts.crossing).toBe(1);
    expect(result.check.ok).toBe(true);
  });

  it('splits the bridge into two halves with extra straights', () => {
    const result = generateLayout({
      inventory: inv({ curve: 18, straight: 20, bridge: 1 }),
      fraction: 1,
      seed: 53,
      attempts: 700,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.nameKey).toBe('splitOverpass');
    expect(result.layout.bridgeSpan).toBeGreaterThan(0);
    expect(result.layout.counts.straight).toBe(20);
    expect(result.layout.counts.bridge).toBe(1);
    expect(
      countBridgeOverpasses(result.layout.pieces, result.layout.joints),
    ).toBeGreaterThanOrEqual(1);
    expect(result.check.ok).toBe(true);
  });

  it('uses most of a huge inventory and rotates split bridge and dogbone', () => {
    const inventory = inv({
      curve: 50,
      straight: 50,
      switch: 50,
      level: 50,
      bridge: 2,
    });
    const usage: Record<string, number> = {};
    const keys: string[] = [];
    const totals: number[] = [];
    for (let i = 0; i < 4; i++) {
      const result = generateLayout({
        inventory,
        fraction: 1,
        nameKeyCounts: { ...usage },
        maxSeenTotal: totals.length ? Math.max(...totals) : 0,
        seed: 100 + i,
        attempts: 400,
      });
      expect(result.ok, `seed ${i}`).toBe(true);
      if (!result.ok) continue;
      keys.push(result.layout.nameKey ?? '?');
      totals.push(result.layout.total);
      usage[result.layout.nameKey ?? '?'] =
        (usage[result.layout.nameKey ?? '?'] ?? 0) + 1;
      expect(result.check.ok, `check ${i}`).toBe(true);
    }
    expect(totals[0]).toBeGreaterThan(120);
    expect(keys[1]).toBe('splitOverpass');
    expect(keys[3]).toBe('doubleLoop');
  }, 120000);

  it('maximizes switches and generates polygon shapes', () => {
    const inventory = inv({
      curve: 50,
      straight: 50,
      switch: 50,
      level: 50,
      bridge: 2,
    });
    const usage: Record<string, number> = {};
    const keys: string[] = [];
    let firstSwitches = 0;
    let maxTotal = 0;
    for (let i = 0; i < 7; i++) {
      const result = generateLayout({
        inventory,
        fraction: 1,
        nameKeyCounts: { ...usage },
        maxSeenTotal: maxTotal,
        seed: 300 + i,
        attempts: 400,
      });
      expect(result.ok, `seed ${i}`).toBe(true);
      if (!result.ok) continue;
      if (i === 0) firstSwitches = result.layout.counts.switch;
      keys.push(result.layout.nameKey ?? '?');
      usage[result.layout.nameKey ?? '?'] =
        (usage[result.layout.nameKey ?? '?'] ?? 0) + 1;
      maxTotal = Math.max(maxTotal, result.layout.total);
      expect(result.check.ok, `check ${i}`).toBe(true);
    }
    expect(firstSwitches).toBe(18);
    expect(keys).toContain('triangleLoop');
    expect(keys).toContain('squareLoop');
    expect(keys).toContain('hexLoop');
  }, 120000);

  it('stays within inventory across many seeds', { timeout: 90000 }, () => {
    const inventory = inv({ curve: 24, straight: 6, switch: 4, level: 1 });
    for (let seed = 1; seed <= 30; seed++) {
      const result = generateLayout({
        inventory,
        fraction: [0.25, 0.5, 0.75, 1][seed % 4],
        seed,
        attempts: 400,
      });
      expect(result.ok, `seed ${seed}`).toBe(true);
      if (!result.ok) continue;
      const c = result.layout.counts;
      expect(c.straight).toBeLessThanOrEqual(inventory.straight);
      expect(c.curve).toBeLessThanOrEqual(inventory.curve);
      expect(c.switch).toBeLessThanOrEqual(inventory.switch);
      expect(c.level).toBeLessThanOrEqual(inventory.level);
      expect(result.check.ok, `seed ${seed} check`).toBe(true);
      expect(result.layout.counts.curve).toBeGreaterThanOrEqual(12);
    }
  });
});
