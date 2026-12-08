import { it } from 'vitest';
import { generateLayout } from '../src/domain/generate';
const inv = { straight:50, curve:50, switch:50, level:50, crossing:0, bridge:2 };
it('families', () => {
  const avoid = new Set<string>();
  for (let i=0;i<12;i++) {
    const r = generateLayout({ inventory: inv, fraction:1, generalOnly:true, nameKeyCounts:{switchWeb:i}, avoid });
    if (!r.ok) { console.log(i,'fail'); continue; }
    const c=r.layout.counts;
    console.log(i, 'sw',c.switch,'cur',c.curve,'st',c.straight,'lv',c.level,'br',c.bridge,'total',r.layout.total,'size',Math.round(r.layout.bbox.maxX-r.layout.bbox.minX),'x',Math.round(r.layout.bbox.maxY-r.layout.bbox.minY),'fp',r.layout.fingerprint.length);
    avoid.add(r.layout.fingerprint);
  }
}, 120000);
