import { describe, expect, it } from 'vitest';
import { generateLayout } from '../src/domain/generate';
import { solveThetaChord } from '../src/domain/thetaChord';
import { checkNetworkLayout } from '../src/domain/verify';

const inventory = {
  straight: 10,
  curve: 40,
  switch: 2,
  level: 1,
  crossing: 2,
  bridge: 1,
};

describe('theta chord network', () => {
  it('closes a central chord with two switches', () => {
    const solution = solveThetaChord(inventory);
    expect(solution).not.toBeNull();
    if (!solution) return;
    expect(solution.counts.switch).toBe(2);
    expect(solution.counts.straight).toBe(8);
    expect(solution.check.ok).toBe(true);
    const covered = new Set(solution.check.route.map((t) => t.piece));
    expect(covered.size).toBe(solution.pieces.length);
    expect(
      checkNetworkLayout(solution.pieces, solution.joints, {
        piece: 0,
        entry: 'stem',
      }).ok,
    ).toBe(true);
  }, 30000);

  it('is used by the generator in chord mode', () => {
    const result = generateLayout({
      inventory,
      fraction: 1,
      seed: 5,
      generalOnly: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.nameKey).toBe('chord');
    expect(result.layout.solverKind).toBe('chord');
    expect(result.layout.counts.switch).toBe(2);
    expect(result.check.ok).toBe(true);
  }, 30000);
});
