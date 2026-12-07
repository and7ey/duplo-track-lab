import { describe, it } from 'vitest';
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
