import { checkLayout, type LayoutCheck } from '../domain/verify';
import { convert, convertWithBridgeMacro } from './wye';
import type { ExactLayout } from './layout';

export interface ExactSimulation {
  check: LayoutCheck;
  coveredPieces: number;
  totalPieces: number;
  routeLength: number;
  ok: boolean;
}

/**
 * Симуляция движения: точная раскладка конвертируется в модель UI,
 * затем проверяется связность, состояния стрелок и маршрут поезда.
 */
export function simulateExact(layout: ExactLayout): ExactSimulation {
  const hasBridgeParts = layout.pieces.some(
    (p) => p.type.id === 'ramp' || p.type.id === 'span',
  );
  const { pieces, joints } = hasBridgeParts
    ? convertWithBridgeMacro(layout)
    : convert(layout);
  const startEntry =
    pieces[0]?.kind === 'switch'
      ? 'stem'
      : pieces[0]?.kind === 'crossing'
        ? 'a'
        : 'a';
  const check = checkLayout(pieces, joints, { piece: 0, entry: startEntry });
  const covered = new Set(check.route.map((t) => t.piece)).size;
  return {
    check,
    coveredPieces: covered,
    totalPieces: pieces.length,
    routeLength: check.routeLength,
    ok: check.ok && covered === pieces.length,
  };
}
