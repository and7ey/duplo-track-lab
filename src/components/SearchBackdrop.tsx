import { useMemo } from 'react';
import { LayoutBuilder, type SeqItem } from '../domain/builder';
import { layoutBBox } from '../domain/verify';
import type { Inventory } from '../domain/types';
import { PieceShape } from './PieceShape';

/**
 * Декоративная «тень поиска»: пока генератор перебирает варианты, в фоне
 * постепенно проявляются детали правдоподобной замкнутой формы. Набор
 * ограничен инвентарём, поэтому картинка не обещает деталей, которых нет.
 * Это визуальная метафора, а не трассировка реального солвера.
 */
export function SearchBackdrop({
  inventory,
  variant = 0,
}: {
  inventory: Inventory;
  variant?: number;
}) {
  const demo = useMemo(() => {
    const canEight = inventory.crossing >= 1 && inventory.curve >= 24;
    const canDogbone = inventory.switch >= 2 && inventory.curve >= 20;
    const b = new LayoutBuilder();
    if (canEight && (!canDogbone || variant % 2 === 1)) {
      return b.buildFigureEight();
    }
    if (canDogbone) return b.buildTeardrop();
    if (inventory.curve >= 12) {
      const items: SeqItem[] = Array.from({ length: 12 }, () => ({
        kind: 'curve',
        turn: 1,
      }));
      return b.buildLoop(items, []);
    }
    return null;
  }, [inventory, variant]);

  if (!demo) return null;

  const box = layoutBBox(demo.pieces);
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
