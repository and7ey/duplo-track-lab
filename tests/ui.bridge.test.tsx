import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { TrackCanvas } from '../src/components/TrackCanvas';
import { generateLayout } from '../src/domain/generate';

describe('3D bridge UI regression', () => {
  it('renders the exact bridge network returned by generateLayout', () => {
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
      seed: 7,
      generalOnly: true,
      forceBridge: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.counts.bridge).toBe(1);
    expect(result.layout.startEntry).toBe('stem');
    const html = renderToString(
      <TrackCanvas
        lang="ru"
        layout={result.layout}
        numbers={false}
        showRoute={true}
        playing={false}
        selected={null}
        onSelect={() => undefined}
        onToggleSwitch={() => undefined}
        onTogglePlay={() => undefined}
      />,
    );
    expect(html).toContain('<svg');
    // Цвета корпуса и настила моста из PieceShape.
    expect(html).toContain('#d8d0c2');
    expect(html).toContain('#efe9dd');
  }, 30000);
});
