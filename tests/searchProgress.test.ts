import { describe, expect, it } from 'vitest';
import { generateLayout } from '../src/domain/generate';
import {
  solveMatching,
  type MatchingStep,
} from '../src/domain/matchingSolver';
import { runSearch } from '../src/domain/searchClient';
import type { SearchProgress } from '../src/domain/searchProgress';
import type { Inventory } from '../src/domain/types';

const inv: Inventory = {
  straight: 12,
  curve: 30,
  switch: 2,
  level: 0,
  crossing: 1,
  bridge: 0,
};

describe('real search progress', () => {
  it('streams matching steps while closing open ports', () => {
    const steps: MatchingStep[] = [];
    const solution = solveMatching(inv, 1, 20000, false, (step) => {
      steps.push(step);
    });

    expect(solution).not.toBeNull();
    expect(steps.some((step) => step.phase === 'attach')).toBe(true);
    expect(steps.some((step) => step.phase === 'close')).toBe(true);
    expect(steps.at(-1)?.phase).toBe('check');
    expect(steps.at(-1)?.open.length).toBe(0);
    expect(
      steps.every((step) => step.openPorts.length === step.open.length),
    ).toBe(true);
  }, 30000);

  it('emits candidate frames from the generator', () => {
    const frames: SearchProgress[] = [];
    const result = generateLayout({
      inventory: { ...inv, curve: 12, straight: 2, switch: 0, crossing: 0 },
      fraction: 1,
      seed: 1,
      attempts: 30,
      onProgress: (progress) => frames.push(progress),
    });

    expect(result.ok).toBe(true);
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.some((frame) => frame.phase === 'candidate')).toBe(true);
    expect(frames.some((frame) => frame.phase === 'stage')).toBe(true);
    expect(
      frames.every(
        (frame) => frame.pieces.length > 0 || frame.phase === 'stage',
      ),
    ).toBe(true);
    expect(frames.every((frame) => frame.seq > 0)).toBe(true);
  }, 20000);

  it('runs through the worker fallback outside a browser', async () => {
    const frames: SearchProgress[] = [];
    const result = await runSearch(
      {
        inventory: { ...inv, curve: 12, straight: 2, switch: 0, crossing: 0 },
        fraction: 1,
        seed: 1,
        attempts: 30,
      },
      (progress) => frames.push(progress),
    );

    expect(result.ok).toBe(true);
    expect(frames.length).toBeGreaterThan(0);
  }, 20000);
});
