import { localPaths, toWorld } from '../domain/geometry';
import type { LayoutModel } from '../domain/types';

export function TrackThumb({ layout }: { layout: LayoutModel }) {
  const { bbox } = layout;
  const w = Math.max(1, bbox.maxX - bbox.minX);
  const h = Math.max(1, bbox.maxY - bbox.minY);
  const pad = 16;
  const paths: { d: string; kind: string }[] = [];
  for (const piece of layout.pieces) {
    for (const path of localPaths(piece.kind, piece.bridgeSpan)) {
      const pts = path.points.map((p) => toWorld(piece, p));
      const d = pts
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${(-p.y).toFixed(1)}`)
        .join(' ');
      paths.push({ d, kind: piece.kind });
    }
  }
  return (
    <svg
      className="track-thumb"
      viewBox={`${bbox.minX - pad} ${-bbox.maxY - pad} ${w + pad * 2} ${h + pad * 2}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      <rect
        x={bbox.minX - pad}
        y={-bbox.maxY - pad}
        width={w + pad * 2}
        height={h + pad * 2}
        fill="#fbf7ec"
      />
      {paths.map((p, i) => (
        <path
          key={i}
          d={p.d}
          fill="none"
          stroke={
            p.kind === 'switch'
              ? '#e14b3b'
              : p.kind === 'level'
                ? '#b99a63'
                : p.kind === 'crossing'
                  ? '#6f7b8c'
                  : p.kind === 'bridge'
                    ? '#8c7a5e'
                    : p.kind === 'curve'
                      ? '#8b93a2'
                      : '#4d5666'
          }
          strokeWidth={9}
          strokeLinecap="round"
          opacity={0.9}
        />
      ))}
    </svg>
  );
}
