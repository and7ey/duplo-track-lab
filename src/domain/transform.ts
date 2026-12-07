import { PARTS, normDeg, rotate, worldPort } from './geometry';
import type { Joint, PieceModel } from './types';

/**
 * Жёстко поворачивает готовый трек. Нужен, чтобы вытянутые треки
 * ложились вдоль экрана, а не вставали вертикально.
 */
export function rotatePieces(
  pieces: PieceModel[],
  joints: Joint[],
  deg: number,
): void {
  for (const piece of pieces) {
    const r = rotate(piece.x, piece.y, deg);
    piece.x = r.x;
    piece.y = r.y;
    piece.heading = normDeg(piece.heading + deg);
    for (const p of PARTS[piece.kind].ports) {
      piece.ports[p.id] = worldPort(
        piece.kind,
        { x: piece.x, y: piece.y, heading: piece.heading },
        p.id,
      );
    }
  }
  for (const joint of joints) {
    const r = rotate(joint.x, joint.y, deg);
    joint.x = r.x;
    joint.y = r.y;
  }
}
