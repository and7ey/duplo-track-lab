import { useMemo } from 'react';
import { LayoutBuilder } from '../domain/builder';
import { layoutBBox } from '../domain/verify';
import { PieceShape } from './PieceShape';

/**
 * Декоративная «тень поиска»: пока генератор перебирает варианты, в фоне
 * постепенно проявляются детали трека. Это не реальный прогресс солвера,
 * а визуальный фон под лоадером.
 */
export function SearchBackdrop({ variant = 0 }: { variant?: number }) {
  const demo = useMemo(() => {
    const b = new LayoutBuilder();
    return variant % 2 === 0 ? b.buildTeardrop() : b.buildFigureEight();
  }, [variant]);
  const box = useMemo(() => layoutBBox(demo.pieces), [demo]);
  const pad = 60;
  const w = Math.max(200, box.maxX - box.minX) + pad * 2;
  const h = Math.max(200, box.maxY - box.minY) + pad * 2;

  return (
    <div className="search-backdrop" aria-hidden="true">
      <svg
        viewBox={`${box.minX - pad} ${-box.maxY - pad} ${w} ${h}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {demo.pieces.map((piece, i) => (
          <g
            key={piece.id}
            transform={`translate(${piece.x} ${-piece.y}) rotate(${-piece.heading}) scale(1,-1)`}
          >
            <g
              className="search-piece"
              style={{ animationDelay: `${i * 35}ms` }}
            >
              <PieceShape
                kind={piece.kind}
                bridgeSpan={piece.bridgeSpan}
                switchState={piece.switchState}
              />
            </g>
          </g>
        ))}
      </svg>
    </div>
  );
}
