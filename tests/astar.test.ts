import { describe, expect, it } from 'vitest';
import { aStarPath } from '../src/domain/astar';
import { MM } from '../src/domain/geometry';

const D = Math.PI / 180;
const c = { x: -32, y: -64 * Math.sin(60 * D), h: 240 };
const d = { x: 32, y: 64 * Math.sin(60 * D), h: 60 };
describe('astar', () => {
  it('crossing c-d', () => {
    const p = aStarPath({ start: c, target: d, blocked: new Set(), maxCurves: 40, maxStraights: 20, nodeLimit: 300000 });
    console.log('path', p ? p.join('') : null, p?.length);
  });
  it('switch l-r', () => {
    const l = { x: MM.straight, y: MM.curveLateral, h: 30 };
    const r = { x: MM.straight, y: -MM.curveLateral, h: 150 };
    const p = aStarPath({ start: l, target: r, blocked: new Set(), maxCurves: 40, maxStraights: 20, nodeLimit: 300000 });
    console.log('switch path', p ? p.join('') : null, p?.length);
  });
});

describe('A* deadline', () => {
  it('stops immediately when the deadline has passed', () => {
    const started = Date.now();
    const path = aStarPath({
      start: { x: 0, y: 0, h: 0 },
      target: { x: 128, y: 0, h: 0 },
      blocked: new Set<string>(),
      maxCurves: 30,
      maxStraights: 10,
      deadline: Date.now() - 1,
    });
    expect(path).toBeNull();
    expect(Date.now() - started).toBeLessThan(100);
  });
});
