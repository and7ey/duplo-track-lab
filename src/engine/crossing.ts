import { countPieces } from '../domain/builder';
import type { Counts, Joint, PieceModel } from '../domain/types';
import { checkLayout, hasCollisions, layoutFingerprint, type LayoutCheck } from '../domain/verify';
import { pieceById, portById, STANDARD_CATALOG } from './catalog';
import { Alg } from './exact';
import { ExactLayout } from './layout';
import { convert } from './wye';

export interface CrossingSolution {
  exact: ExactLayout;
  pieces: PieceModel[];
  joints: Joint[];
  counts: Counts;
  total: number;
  fingerprint: string;
  check: LayoutCheck;
  forcedMm: number;
}

/**
 * Классическая восьмёрка с X-пересечением. Замыкание требует натяга
 * 2×4.595 мм — это измеренный люфт DUPLO, поэтому форма помечается
 * forcedMm и не выдаётся за точную.
 */
export function solveCrossingFigureEight(): CrossingSolution | null {
  const crossing = pieceById(STANDARD_CATALOG, 'crossing')!;
  const curve = pieceById(STANDARD_CATALOG, 'curve')!;
  const straight = pieceById(STANDARD_CATALOG, 'straight')!;
  const layout = new ExactLayout();
  const c = layout.place(crossing, Alg.zero, Alg.zero, Alg.zero, 0);
  const run = (from: { piece: number; port: string }, seq: string) => {
    let cur = from;
    for (const ch of seq) {
      const type = ch === 'S' ? straight : curve;
      const pose = layout.port(cur.piece, cur.port);
      const kind = portById(layout.pieces[cur.piece].type, cur.port)!.kind;
      const entry = ch === 'R' ? 'b' : 'a';
      const next = layout.attach(type, entry, pose, kind, cur);
      cur = { piece: next.id, port: ch === 'R' ? 'a' : 'b' };
    }
    return cur;
  };
  try {
    const first = run({ piece: c.id, port: 'b' }, 'RRRRSRRRRRRRL');
    const g1 = layout.connectForced(first, { piece: c.id, port: 'c' }, 5);
    if (g1 === null) return null;
    const second = run({ piece: c.id, port: 'd' }, 'RLLLLLLLSLLLL');
    const g2 = layout.connectForced(second, { piece: c.id, port: 'a' }, 5);
    if (g2 === null) return null;
    const converted = convert(layout);
    if (hasCollisions(converted.pieces, converted.joints)) return null;
    const check = checkLayout(converted.pieces, converted.joints, {
      piece: 0,
      entry: 'a',
    });
    if (!check.ok) return null;
    const counts = countPieces(converted.pieces);
    return {
      exact: layout,
      pieces: converted.pieces,
      joints: converted.joints,
      counts,
      total:
        counts.straight +
        counts.curve +
        counts.switch +
        counts.level +
        counts.crossing +
        counts.bridge * 4,
      fingerprint: layoutFingerprint(converted.pieces),
      check,
      forcedMm: g1 + g2,
    };
  } catch {
    return null;
  }
}
