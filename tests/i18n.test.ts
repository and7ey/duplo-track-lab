import { describe, expect, it } from 'vitest';
import {
  countUnit,
  describeCounts,
  layoutName,
  t,
} from '../src/i18n';
import { generateLayout } from '../src/domain/generate';

describe('i18n', () => {
  it('uses Russian plural forms', () => {
    expect(countUnit('ru', 1, 'bridge')).toBe('1 мост');
    expect(countUnit('ru', 2, 'bridge')).toBe('2 моста');
    expect(countUnit('ru', 5, 'bridge')).toBe('5 мостов');
    expect(countUnit('ru', 21, 'curve')).toBe('21 кривая');
    expect(countUnit('ru', 11, 'curve')).toBe('11 кривых');
    expect(countUnit('ru', 1, 'crossing')).toBe('1 пересечение');
    expect(countUnit('ru', 3, 'crossing')).toBe('3 пересечения');
    expect(countUnit('ru', 7, 'crossing')).toBe('7 пересечений');
  });

  it('uses English plural forms', () => {
    expect(countUnit('en', 1, 'piece')).toBe('1 piece');
    expect(countUnit('en', 2, 'piece')).toBe('2 pieces');
    expect(countUnit('en', 1, 'level')).toBe('1 level crossing');
    expect(countUnit('en', 3, 'level')).toBe('3 level crossings');
    expect(countUnit('en', 2, 'crossing')).toBe('2 crossings');
  });

  it('describes counts and names in both languages', () => {
    const counts = {
      straight: 2,
      curve: 12,
      switch: 0,
      level: 0,
      crossing: 1,
      bridge: 1,
    };
    expect(describeCounts('ru', counts)).toBe(
      '12 кривых · 2 прямые · 1 пересечение · 1 мост (4 детали)',
    );
    expect(describeCounts('en', counts)).toBe(
      '12 curves · 2 straights · 1 crossing · 1 bridge (4 pieces)',
    );
    expect(layoutName('ru', 'passingLoop', '')).toBe('Разъезд');
    expect(layoutName('en', 'passingLoop', '')).toBe('Passing loop');
    expect(t('en', 'stage.total', { n: '26 pieces' })).toBe('26 pieces total');
  });

  it('localizes generator errors', () => {
    const result = generateLayout({
      inventory: {
        straight: 1,
        curve: 10,
        switch: 2,
        level: 1,
        crossing: 0,
        bridge: 0,
      },
      fraction: 1,
      lang: 'en',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toContain('Not enough curves');
    expect(result.advice).toContain('Add 2 more');
  });
});
