import { describe, expect, it } from 'vitest';
import {
  GALLERY_COUNT,
  allGalleryLayouts,
  pickGalleryLayout,
} from '../src/domain/gallery';
import { generateLayout } from '../src/domain/generate';
import { checkLayout, hasCollisions } from '../src/domain/verify';
import type { Inventory } from '../src/domain/types';

const big: Inventory = {
  straight: 50,
  curve: 50,
  switch: 50,
  level: 50,
  crossing: 0,
  bridge: 2,
};

describe('offline switch-network gallery', () => {
  it('contains valid, distinct networks', () => {
    expect(GALLERY_COUNT).toBeGreaterThanOrEqual(40);
    const layouts = allGalleryLayouts();
    const fingerprints = new Set<string>();
    for (const layout of layouts) {
      const check = checkLayout(layout.pieces, layout.joints, {
        piece: 0,
        entry: 'stem',
      });
      expect(check.ok).toBe(true);
      expect(hasCollisions(layout.pieces, layout.joints)).toBe(false);
      fingerprints.add(layout.fingerprint);
    }
    expect(fingerprints.size).toBe(layouts.length);
  });

  it('is returned instantly by general-only generation', () => {
    const t0 = performance.now();
    const result = generateLayout({
      inventory: big,
      fraction: 1,
      seed: 1,
      generalOnly: true,
    });
    const ms = performance.now() - t0;
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.solverKind).toBe('gallery');
    expect(result.check.ok).toBe(true);
    expect(result.note).toContain('офлайн-галереи');
    expect(ms).toBeLessThan(200);
  });

  it('picks different layouts for different seeds', () => {
    const sizes = new Set<number>();
    const fps = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) {
      const layout = pickGalleryLayout(big, seed);
      expect(layout).not.toBeNull();
      if (!layout) return;
      sizes.add(layout.counts.switch);
      fps.add(layout.fingerprint);
      const check = checkLayout(layout.pieces, layout.joints, {
        piece: 0,
        entry: 'stem',
      });
      expect(check.ok).toBe(true);
    }
    expect(sizes.size).toBeGreaterThanOrEqual(2);
    expect(fps.size).toBeGreaterThanOrEqual(3);
  });
});
