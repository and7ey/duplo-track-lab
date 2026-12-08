import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { TrackCanvas } from '../src/components/TrackCanvas';
import { generateLayout } from '../src/domain/generate';

describe('crossing UI regression', () => {
  it('renders the crossing layout without throwing', () => {
    const result = generateLayout({
      inventory: {
        straight: 50,
        curve: 50,
        switch: 50,
        level: 50,
        crossing: 4,
        bridge: 2,
      },
      fraction: 1,
      seed: 1,
      generalOnly: true,
      forceCrossing: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const html = renderToString(
      <TrackCanvas
        lang="ru"
        layout={result.layout}
        numbers={false}
        showRoute={false}
        playing={false}
        selected={null}
        onSelect={() => undefined}
        onToggleSwitch={() => undefined}
        onTogglePlay={() => undefined}
      />,
    );
    expect(html).toContain('<svg');
    expect(html).toContain('crossing');
  }, 30000);
});
