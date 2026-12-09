import { describe, expect, it } from 'vitest';
import { solveRandomGraph } from '../src/domain/randomGraph';
import { generateLayout } from '../src/domain/generate';
import { hasCollisions } from '../src/domain/verify';
import type { Inventory } from '../src/domain/types';

const big: Inventory = {
  straight: 50,
  curve: 50,
  switch: 50,
  level: 50,
  crossing: 0,
  bridge: 2,
};

describe('free port-growth graph engine', () => {
  it('grows closed graphs without fixed topology templates', () => {
    const solutions = solveRandomGraph(big, 2, 8000);
    expect(solutions.length).toBeGreaterThan(0);
    for (const solution of solutions) {
      expect(solution.mode).toBe('random');
      expect(solution.wyes).toBeGreaterThanOrEqual(4);
      expect(solution.counts.switch).toBeGreaterThanOrEqual(12);
      expect(solution.counts.level).toBeGreaterThanOrEqual(1);
      expect(solution.check.ok).toBe(true);
      expect(solution.check.reasons).toEqual([]);
      expect(solution.check.lapsToCover).toBe(1);
      expect(hasCollisions(solution.pieces, solution.joints)).toBe(false);
    }
  }, 30000);

  it('produces different topology signatures for different seeds', async () => {
    const fingerprints = new Set<string>();
    const signatures = new Set<string>();
    for (let seed = 1; seed <= 3; seed++) {
      await new Promise((r) => setTimeout(r, 10));
      for (const solution of solveRandomGraph(big, seed, 8000)) {
        fingerprints.add(solution.fingerprint);
        signatures.add(
          `${solution.wyes}:${solution.balloons}:${solution.counts.switch}:${solution.counts.curve}:${solution.counts.level}`,
        );
      }
    }
    expect(fingerprints.size).toBeGreaterThanOrEqual(3);
    expect(signatures.size).toBeGreaterThanOrEqual(3);
  }, 120000);

  it('is the primary general-only generator', async () => {
    const result = generateLayout({
      inventory: big,
      fraction: 1,
      seed: 1,
      generalOnly: true,
      randomTimeBudgetMs: 10000,
      matchingTimeBudgetMs: 16000,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(['v2', 'gallery', 'random', 'chord']).toContain(
        result.layout.solverKind,
      );
    expect(result.layout.counts.switch).toBeGreaterThanOrEqual(12);
    expect(result.layout.counts.level).toBeGreaterThanOrEqual(1);
    expect(result.check.ok).toBe(true);
    expect(result.note).toMatch(/без готовых шаблонов|офлайн-галереи|движком v2/);
  }, 60000);

  it('gives different tracks on consecutive generations', async () => {
    const avoid = new Set<string>();
    const fingerprints = new Set<string>();
    const switches = new Set<number>();
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 10));
      const result = generateLayout({
        inventory: big,
        fraction: 1,
        generalOnly: true,
        nameKeyCounts: { switchWeb: i },
        avoid,
        randomTimeBudgetMs: 10000,
        matchingTimeBudgetMs: 16000,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(['v2', 'gallery', 'random', 'chord']).toContain(
        result.layout.solverKind,
      );
      fingerprints.add(result.layout.fingerprint);
      switches.add(result.layout.counts.switch);
      avoid.add(result.layout.fingerprint);
    }
    expect(fingerprints.size).toBeGreaterThanOrEqual(2);
    expect(switches.size).toBeGreaterThanOrEqual(2);
  }, 120000);
});
