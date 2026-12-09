import { describe, expect, it } from 'vitest';
import { solveMatching } from '../src/domain/matchingSolver';
import { generateLayout } from '../src/domain/generate';
import { checkLayout } from '../src/domain/verify';
import type { Inventory } from '../src/domain/types';

const inv: Inventory = {
  straight: 6,
  curve: 30,
  switch: 2,
  level: 0,
  crossing: 0,
  bridge: 0,
};

describe('switch-only matching', () => {
  it('can join two switches directly', () => {
    let found = false;
    for (let seed = 1; seed <= 8 && !found; seed++) {
      const solution = solveMatching(inv, seed, 3000);
      if (!solution) continue;
      if (
        !checkLayout(solution.pieces, solution.joints, {
          piece: 0,
          entry: solution.startEntry,
        }).ok
      ) {
        continue;
      }
      found = solution.joints.some(
        (joint) =>
          solution.pieces[joint.a.piece].kind === 'switch' &&
          solution.pieces[joint.b.piece].kind === 'switch',
      );
    }
    expect(found).toBe(true);
  }, 20000);

  it('appears in the generator rotation as a switch web', () => {
    const usage: Record<string, number> = {};
    const avoid = new Set<string>();
    let maxSeen = 0;
    let found = false;
    for (let seed = 1; seed <= 6; seed++) {
      const result = generateLayout({
        inventory: inv,
        fraction: 1,
        seed,
        attempts: 300,
        nameKeyCounts: { ...usage },
        avoid,
        maxSeenTotal: maxSeen,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      if (result.layout.matching) {
        found = true;
        expect(result.layout.nameKey).toBe('switchWeb');
        expect(result.layout.solverKind).toBe('port');
        expect(result.check.ok).toBe(true);
      }
      usage[result.layout.nameKey ?? '?'] =
        (usage[result.layout.nameKey ?? '?'] ?? 0) + 1;
      avoid.add(result.layout.fingerprint);
      maxSeen = Math.max(maxSeen, result.layout.total);
    }
    expect(found).toBe(true);
  }, 30000);
});

describe('general-only mode', () => {
  it('builds a search-only network without template families', () => {
    const result = generateLayout({
      inventory: inv,
      fraction: 1,
      seed: 3,
      generalOnly: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.matching).toBe(true);
    expect(result.layout.solverKind).toBe('port');
    expect(result.layout.nameKey).toBe('switchWeb');
    expect(result.layout.source).toBe('solver');
    expect(result.check.ok).toBe(true);
    expect(result.note).toContain('поиском');
  }, 30000);

  it('varies the search-built network across generations', () => {
    const avoid = new Set<string>();
    const fingerprints = new Set<string>();
    for (let seed = 1; seed <= 4; seed++) {
      const result = generateLayout({
        inventory: inv,
        fraction: 1,
        seed,
        generalOnly: true,
        avoid,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      fingerprints.add(result.layout.fingerprint);
      avoid.add(result.layout.fingerprint);
    }
    expect(fingerprints.size).toBeGreaterThan(1);
  }, 30000);

  it('falls back to a closed loop when switches are missing', () => {
    const result = generateLayout({
      inventory: { ...inv, switch: 0 },
      fraction: 1,
      generalOnly: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.counts.switch).toBe(0);
    expect(result.check.ok).toBe(true);
  });
});
