import { useEffect, useMemo, useState } from 'react';
import {
  placementFromPort,
  worldPort,
  type PartKind,
  type Pose,
} from '../domain/geometry';
import type { PieceModel } from '../domain/types';
import { layoutBBox } from '../domain/verify';
import type { SearchProgress } from '../domain/searchProgress';
import { PieceShape } from './PieceShape';

/** Декоративная сборка, пока солвер ещё не прислал первый кадр. */
function syntheticAssembly(): PieceModel[] {
  const pattern = 'WLLSSRRSSLLSSRRSSLLSSRRSS';
  const pieces: PieceModel[] = [];
  let cursor: Pose = { x: 0, y: 0, h: 0 };
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    const kind: PartKind = ch === 'S' ? 'straight' : ch === 'W' ? 'switch' : 'curve';
    const entry = ch === 'R' ? 'b' : ch === 'W' ? 'stem' : 'a';
    const nextPort = ch === 'R' ? 'a' : ch === 'W' ? 'l' : 'b';
    const pose = placementFromPort(kind, entry, cursor);
    const piece: PieceModel = {
      id: i,
      kind,
      x: pose.x,
      y: pose.y,
      heading: pose.heading,
      ports: {},
      switchState: 0,
    };
    pieces.push(piece);
    cursor = worldPort(kind, piece, nextPort);
  }
  return pieces;
}

/**
 * Реальный снимок поиска: детали, которые солвер уже поставил, и открытые
 * порты, которые он пытается замкнуть. Детали проявляются по одной, а
 * последняя рисуется отдельным слоем выше лоадера.
 */
export function SearchBackdrop({
  progress,
}: {
  progress: SearchProgress | null;
}) {
  const key = progress ? `${progress.batch}:${progress.attempt}` : 'none';
  const [revealed, setRevealed] = useState(0);
  const synthetic = useMemo(() => syntheticAssembly(), []);
  const allPieces =
    progress && progress.pieces.length > 0 ? progress.pieces : synthetic;

  useEffect(() => {
    setRevealed(0);
  }, [key]);

  useEffect(() => {
    const target = allPieces.length;
    if (revealed >= target) return;
    const timer = window.setTimeout(
      () => setRevealed((value) => Math.min(target, value + 1)),
      70,
    );
    return () => window.clearTimeout(timer);
  }, [allPieces, revealed]);
  const visible = allPieces.slice(
    0,
    Math.max(1, Math.min(revealed, allPieces.length)),
  );
  const latest = visible[visible.length - 1];
  const box = layoutBBox(allPieces);
  const pad = 90;
  const step = 160;
  const minX = Math.floor((box.minX - pad) / step) * step;
  const maxX = Math.ceil((box.maxX + pad) / step) * step;
  const minY = Math.floor((box.minY - pad) / step) * step;
  const maxY = Math.ceil((box.maxY + pad) / step) * step;
  const viewBox = `${minX} ${-maxY} ${Math.max(step, maxX - minX)} ${Math.max(
    step,
    maxY - minY,
  )}`;

  const renderPiece = (piece: (typeof visible)[number], isLatest: boolean) => (
    <g
      key={`${progress?.batch ?? 0}:${progress?.attempt ?? 0}:${piece.id}`}
      transform={`translate(${piece.x} ${-piece.y}) rotate(${-piece.heading}) scale(1,-1)`}
    >
      <g className={`search-piece ${isLatest ? 'is-latest' : 'is-past'}`}>
        <PieceShape
          kind={piece.kind}
          bridgeSpan={piece.bridgeSpan}
          switchState={piece.switchState}
        />
      </g>
    </g>
  );

  return (
    <>
      <div className="search-backdrop" aria-hidden="true">
        <svg viewBox={viewBox} preserveAspectRatio="xMidYMid meet">
          {visible.map((piece) => renderPiece(piece, false))}
          {(progress?.openPorts ?? []).map((point, index) => (
            <g
              key={`${progress?.batch ?? 0}:${progress?.attempt ?? 0}:port:${index}`}
              className="search-port"
            >
              <circle cx={point.x} cy={-point.y} r={10} />
              <circle cx={point.x} cy={-point.y} r={4} />
            </g>
          ))}
        </svg>
      </div>
      <div className="search-latest-layer" aria-hidden="true">
        <svg viewBox={viewBox} preserveAspectRatio="xMidYMid meet">
          {renderPiece(latest, true)}
        </svg>
      </div>
    </>
  );
}
