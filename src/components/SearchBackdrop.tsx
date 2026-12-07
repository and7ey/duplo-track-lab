import { layoutBBox } from '../domain/verify';
import type { SearchProgress } from '../domain/searchProgress';
import { PieceShape } from './PieceShape';

/**
 * Реальный снимок поиска: детали, которые солвер уже поставил, и открытые
 * порты, которые он пытается замкнуть. Ничего декоративного здесь нет —
 * компонент рисует ровно тот кадр, который пришёл из воркера.
 */
export function SearchBackdrop({
  progress,
}: {
  progress: SearchProgress | null;
}) {
  if (!progress || progress.pieces.length === 0) return null;

  const box = layoutBBox(progress.pieces);
  const pad = 90;
  const step = 160;
  const minX = Math.floor((box.minX - pad) / step) * step;
  const maxX = Math.ceil((box.maxX + pad) / step) * step;
  const minY = Math.floor((box.minY - pad) / step) * step;
  const maxY = Math.ceil((box.maxY + pad) / step) * step;

  return (
    <div className="search-backdrop" aria-hidden="true">
      <svg
        viewBox={`${minX} ${-maxY} ${Math.max(step, maxX - minX)} ${Math.max(
          step,
          maxY - minY,
        )}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {progress.pieces.map((piece) => (
          <g
            key={`${progress.batch}:${progress.attempt}:${piece.id}`}
            transform={`translate(${piece.x} ${-piece.y}) rotate(${-piece.heading}) scale(1,-1)`}
          >
            <g className="search-piece">
              <PieceShape
                kind={piece.kind}
                bridgeSpan={piece.bridgeSpan}
                switchState={piece.switchState}
              />
            </g>
          </g>
        ))}
        {progress.openPorts.map((point, index) => (
          <g
            key={`${progress.batch}:${progress.attempt}:port:${index}`}
            className="search-port"
          >
            <circle cx={point.x} cy={-point.y} r={10} />
            <circle cx={point.x} cy={-point.y} r={4} />
          </g>
        ))}
      </svg>
    </div>
  );
}
