import { pieceById, portById, STANDARD_CATALOG } from './catalog';
import type { ExactLayout } from './layout';
import type { ExactPose } from './pose';

export interface BridgeEdge {
  end: { piece: number; port: string };
  rampPieces: number;
  spanPieces: number;
}

/**
 * Точный 3D-мост: ramp → span → span → ramp.
 * Подъём 57.6 + 19.2 + 19.2 + 57.6 = 153.6? Нет: crest 76.8,
 * спуск возвращает z=0; длина 320+192+192+320 = 1024 мм.
 *
 * Стыки: ramp_top↔arch_foot, arch_crest↔arch_crest,
 * arch_foot↔ramp_top. Высоты проверяются точными z-координатами.
 */
export function buildBridgeEdge(
  layout: ExactLayout,
  from: { piece: number; port: string },
): BridgeEdge | null {
  const ramp = pieceById(STANDARD_CATALOG, 'ramp')!;
  const span = pieceById(STANDARD_CATALOG, 'span')!;
  try {
    let cursor = from;
    const attach = (
      type: typeof ramp,
      entry: string,
      at: { piece: number; port: string },
    ) => {
      const pose: ExactPose = layout.port(at.piece, at.port);
      const kind = portById(
        layout.pieces[at.piece].type,
        at.port,
      )!.kind;
      return layout.attach(type, entry, pose, kind, at);
    };
    let piece = attach(ramp, 'low', cursor);
    cursor = { piece: piece.id, port: 'high' };
    piece = attach(span, 'foot', cursor);
    cursor = { piece: piece.id, port: 'crest' };
    piece = attach(span, 'crest', cursor);
    cursor = { piece: piece.id, port: 'foot' };
    piece = attach(ramp, 'high', cursor);
    return {
      end: { piece: piece.id, port: 'low' },
      rampPieces: 2,
      spanPieces: 2,
    };
  } catch {
    return null;
  }
}
