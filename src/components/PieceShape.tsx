import { MM, bridgeLength, type PartKind, type Vec } from '../domain/geometry';

const COLORS = {
  bed: '#c9ced7',
  bedEdge: '#9fa7b3',
  deck: '#e4e8ed',
  rail: '#3f4858',
  railTop: '#75808f',
  tie: '#adb5c0',
  tab: '#9fa6b1',
  tabTop: '#d4d9df',
  lever: '#e14b3b',
  leverDark: '#a9271b',
  crossing: '#e7d7b6',
  crossingEdge: '#c9b48c',
  bridge: '#d8d0c2',
  bridgeEdge: '#a89a86',
  bridgeDeck: '#efe9dd',
  bridgeBeam: '#9c8f7c',
  bridgeRed: '#c94b3a',
};

function pt(p: Vec): string {
  return `${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
}

export function arcPoints(
  cx: number,
  cy: number,
  r: number,
  a0: number,
  a1: number,
  steps = 16,
): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((a0 + ((a1 - a0) * i) / steps) * Math.PI) / 180;
    out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return out;
}

function polyline(points: Vec[]): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${pt(p)}`).join(' ');
}

function bandPath(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  a0: number,
  a1: number,
): string {
  const outer = arcPoints(cx, cy, rOuter, a0, a1);
  const inner = arcPoints(cx, cy, rInner, a0, a1);
  return `${polyline(outer)} L ${pt(inner[inner.length - 1])} ${polyline(
    [...inner].reverse(),
  ).replace(/^M/, 'L')} Z`;
}

function Tab({ x, y, h }: { x: number; y: number; h: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${h})`}>
      <rect
        x={-8}
        y={-24}
        width={16}
        height={48}
        rx={6}
        fill={COLORS.tab}
        stroke="#8c939e"
        strokeWidth={1.5}
      />
      <rect x={-4} y={-18} width={8} height={36} rx={3} fill={COLORS.tabTop} />
    </g>
  );
}

function StraightShape({ level }: { level: boolean }) {
  return (
    <>
      <rect
        x={-6}
        y={-32}
        width={MM.straight + 12}
        height={64}
        rx={13}
        fill={COLORS.bed}
        stroke={COLORS.bedEdge}
        strokeWidth={1.5}
      />
      <rect
        x={2}
        y={-25}
        width={MM.straight - 4}
        height={50}
        rx={9}
        fill={COLORS.deck}
      />
      {level && (
        <>
          <rect
            x={-18}
            y={-82}
            width={MM.straight + 36}
            height={164}
            rx={10}
            fill={COLORS.crossing}
            stroke={COLORS.crossingEdge}
            strokeWidth={2}
            opacity={0.96}
          />
          <rect
            x={24}
            y={-79}
            width={80}
            height={158}
            fill="#8d8375"
            opacity={0.22}
          />
          <line
            x1={MM.straight / 2}
            y1={-76}
            x2={MM.straight / 2}
            y2={76}
            stroke="#fffaf0"
            strokeWidth={5}
            strokeDasharray="16 14"
            opacity={0.9}
          />
          <line x1={30} y1={-79} x2={30} y2={79} stroke="#fffaf0" strokeWidth={3} opacity={0.75} />
          <line x1={98} y1={-79} x2={98} y2={79} stroke="#fffaf0" strokeWidth={3} opacity={0.75} />
          <line x1={-16} y1={-80} x2={MM.straight + 16} y2={-80} stroke="#fffaf0" strokeWidth={4} opacity={0.6} />
          <line x1={-16} y1={80} x2={MM.straight + 16} y2={80} stroke="#fffaf0" strokeWidth={4} opacity={0.6} />
        </>
      )}
      {Array.from({ length: 5 }).map((_, i) => (
        <line
          key={i}
          x1={18 + i * 23}
          y1={-29}
          x2={18 + i * 23}
          y2={29}
          stroke={COLORS.tie}
          strokeWidth={5}
          strokeLinecap="round"
        />
      ))}
      {[20, -20].map((y) => (
        <g key={y}>
          <line
            x1={0}
            y1={y}
            x2={MM.straight}
            y2={y}
            stroke={COLORS.rail}
            strokeWidth={9}
            strokeLinecap="round"
          />
          <line
            x1={2}
            y1={y}
            x2={MM.straight - 2}
            y2={y}
            stroke={COLORS.railTop}
            strokeWidth={2.5}
          />
        </g>
      ))}
      <Tab x={0} y={0} h={0} />
      <Tab x={MM.straight} y={0} h={0} />
    </>
  );
}

function CurveShape() {
  const R = MM.curveRadius;
  const ties = [];
  for (let a = -88; a <= -62; a += 4) {
    const p1 = arcPoints(0, R, 226, a, a, 1)[0];
    const p2 = arcPoints(0, R, 286, a, a, 1)[0];
    ties.push(
      <line
        key={a}
        x1={p1.x}
        y1={p1.y}
        x2={p2.x}
        y2={p2.y}
        stroke={COLORS.tie}
        strokeWidth={5}
        strokeLinecap="round"
      />,
    );
  }
  return (
    <>
      <path
        d={bandPath(0, R, 224, 288, -90.5, -59.5)}
        fill={COLORS.bed}
        stroke={COLORS.bedEdge}
        strokeWidth={1.5}
      />
      <path
        d={bandPath(0, R, 231, 281, -89.2, -60.8)}
        fill={COLORS.deck}
      />
      {ties}
      {[20, -20].map((dy) => (
        <g key={dy}>
          <path
            d={polyline(arcPoints(0, R, R + dy, -89.5, -60.5))}
            fill="none"
            stroke={COLORS.rail}
            strokeWidth={9}
            strokeLinecap="round"
          />
          <path
            d={polyline(arcPoints(0, R, R + dy, -89, -61))}
            fill="none"
            stroke={COLORS.railTop}
            strokeWidth={2.5}
          />
        </g>
      ))}
      <Tab x={0} y={0} h={90} />
      <Tab
        x={MM.straight}
        y={MM.curveLateral}
        h={MM.curveTurn - 90}
      />
    </>
  );
}

function CrossingShape() {
  const half = MM.crossingLeg;
  const angle = MM.crossingAngle;
  const run = (rotated: boolean) => {
    const ties = [];
    for (let x = -48; x <= 48; x += 16) {
      ties.push(
        <line
          key={x}
          x1={x}
          y1={-29}
          x2={x}
          y2={29}
          stroke={COLORS.tie}
          strokeWidth={5}
          strokeLinecap="round"
        />,
      );
    }
    return (
      <g transform={rotated ? `rotate(${angle})` : undefined}>
        <rect
          x={-half - 6}
          y={-32}
          width={half * 2 + 12}
          height={64}
          rx={13}
          fill={COLORS.bed}
          stroke={COLORS.bedEdge}
          strokeWidth={1.5}
        />
        <rect
          x={-half + 2}
          y={-25}
          width={half * 2 - 4}
          height={50}
          rx={9}
          fill={COLORS.deck}
        />
        {ties}
        {[20, -20].map((y) => (
          <g key={y}>
            <line
              x1={-half}
              y1={y}
              x2={half}
              y2={y}
              stroke={COLORS.rail}
              strokeWidth={9}
              strokeLinecap="round"
            />
            <line
              x1={-half + 2}
              y1={y}
              x2={half - 2}
              y2={y}
              stroke={COLORS.railTop}
              strokeWidth={2.5}
            />
          </g>
        ))}
      </g>
    );
  };
  return (
    <>
      {run(false)}
      {run(true)}
      {/* Открытый центр крестовины: колёса проходят по своим рельсам. */}
      <rect
        x={-17}
        y={-17}
        width={34}
        height={34}
        rx={3}
        fill={COLORS.bedEdge}
        opacity={0.35}
      />
      <Tab x={-half} y={0} h={0} />
      <Tab x={half} y={0} h={0} />
      <Tab
        x={-half * Math.cos((angle * Math.PI) / 180)}
        y={-half * Math.sin((angle * Math.PI) / 180)}
        h={angle}
      />
      <Tab
        x={half * Math.cos((angle * Math.PI) / 180)}
        y={half * Math.sin((angle * Math.PI) / 180)}
        h={angle}
      />
    </>
  );
}

function BridgeShape({ span = 0 }: { span?: number }) {
  const L = bridgeLength(span);
  const ties = [];
  for (let x = 20; x < L; x += 32) {
    ties.push(
      <line
        key={x}
        x1={x}
        y1={-27}
        x2={x}
        y2={27}
        stroke={COLORS.tie}
        strokeWidth={5}
        strokeLinecap="round"
      />,
    );
  }
  const trusses = [];
  for (let x = 12; x < L - 12; x += 64) {
    // У раздвинутого моста фермы остаются только на половинах, а между
    // ними идёт обычный поднятый путь на опорах.
    if (
      span > 0 &&
      x + 64 > MM.bridgeHalf - 24 &&
      x < L - MM.bridgeHalf + 24
    ) {
      continue;
    }
    trusses.push(
      <g key={x}>
        <path
          d={`M ${x} -34 L ${x + 32} -44 L ${x + 64} -34`}
          fill="none"
          stroke={COLORS.bridgeBeam}
          strokeWidth={4}
          opacity={0.75}
        />
        <path
          d={`M ${x} 34 L ${x + 32} 44 L ${x + 64} 34`}
          fill="none"
          stroke={COLORS.bridgeBeam}
          strokeWidth={4}
          opacity={0.75}
        />
      </g>,
    );
  }
  const sections: number[] = [];
  if (span > 0) {
    // Половины моста и стыки прямых на поднятом участке.
    sections.push(MM.bridgeHalf, L - MM.bridgeHalf);
    for (let k = 1; k < span; k++) {
      sections.push(MM.bridgeHalf + MM.straight * k);
    }
  } else {
    sections.push(320, 512, 704);
  }
  const redBits = span > 0
    ? [330, 480, L - 544, L - 330]
    : [330, 480, 544, 694];
  const supports: number[] = [];
  if (span > 0) {
    for (let x = MM.bridgeHalf + 64; x < L - MM.bridgeHalf; x += 128) {
      supports.push(x);
    }
  }
  return (
    <>
      <rect
        x={-10}
        y={-46}
        width={L + 20}
        height={92}
        rx={16}
        fill={COLORS.bridge}
        stroke={COLORS.bridgeEdge}
        strokeWidth={2}
      />
      <rect
        x={2}
        y={-27}
        width={L - 4}
        height={54}
        rx={9}
        fill={COLORS.bridgeDeck}
      />
      <rect x={-8} y={-48} width={L + 16} height={12} rx={4} fill={COLORS.bridgeBeam} />
      <rect x={-8} y={36} width={L + 16} height={12} rx={4} fill={COLORS.bridgeBeam} />
      {trusses}
      {span > 0 && (
        <rect
          x={MM.bridgeHalf + 4}
          y={-39}
          width={L - MM.bridgeHalf * 2 - 8}
          height={78}
          rx={8}
          fill={COLORS.bridgeDeck}
          opacity={0.72}
        />
      )}
      {span > 0 &&
        [MM.bridgeHalf, L - MM.bridgeHalf].map((x) => (
          <line
            key={`seam${x}`}
            x1={x}
            y1={-46}
            x2={x}
            y2={46}
            stroke={COLORS.bridgeBeam}
            strokeWidth={5}
            opacity={0.9}
          />
        ))}
      {sections.map((x) => (
        <line
          key={`s${x}`}
          x1={x}
          y1={-40}
          x2={x}
          y2={40}
          stroke={COLORS.bridgeEdge}
          strokeWidth={3}
          opacity={0.7}
        />
      ))}
      {redBits.map((x) => (
        <g key={`r${x}`}>
          <rect
            x={x}
            y={-42}
            width={22}
            height={12}
            rx={4}
            fill={COLORS.bridgeRed}
            opacity={0.9}
          />
          <rect
            x={x}
            y={30}
            width={22}
            height={12}
            rx={4}
            fill={COLORS.bridgeRed}
            opacity={0.9}
          />
        </g>
      ))}
      {supports.map((x) => (
        <g key={`p${x}`}>
          <rect
            x={x - 10}
            y={-62}
            width={20}
            height={14}
            rx={3}
            fill={COLORS.bridgeRed}
            opacity={0.95}
          />
          <rect
            x={x - 10}
            y={48}
            width={20}
            height={14}
            rx={3}
            fill={COLORS.bridgeRed}
            opacity={0.95}
          />
          <rect x={x - 4} y={-52} width={8} height={10} fill="#8f2f22" opacity={0.85} />
          <rect x={x - 4} y={42} width={8} height={10} fill="#8f2f22" opacity={0.85} />
        </g>
      ))}
      {ties}
      {[20, -20].map((y) => (
        <g key={y}>
          <line
            x1={0}
            y1={y}
            x2={L}
            y2={y}
            stroke={COLORS.rail}
            strokeWidth={9}
            strokeLinecap="round"
          />
          <line x1={2} y1={y} x2={L - 2} y2={y} stroke={COLORS.railTop} strokeWidth={2.5} />
        </g>
      ))}
      <Tab x={0} y={0} h={0} />
      <Tab x={L} y={0} h={0} />
    </>
  );
}

function SwitchShape({ state }: { state: 0 | 1 }) {
  const R = MM.curveRadius;
  const ties = [];
  for (let a = -88; a <= -62; a += 5) {
    const p1 = arcPoints(0, R, 226, a, a, 1)[0];
    const p2 = arcPoints(0, R, 286, a, a, 1)[0];
    ties.push(
      <line
        key={`l${a}`}
        x1={p1.x}
        y1={p1.y}
        x2={p2.x}
        y2={p2.y}
        stroke={COLORS.tie}
        strokeWidth={5}
        strokeLinecap="round"
      />,
    );
    const q1 = arcPoints(0, -R, 226, -a, -a, 1)[0];
    const q2 = arcPoints(0, -R, 286, -a, -a, 1)[0];
    ties.push(
      <line
        key={`r${a}`}
        x1={q1.x}
        y1={q1.y}
        x2={q2.x}
        y2={q2.y}
        stroke={COLORS.tie}
        strokeWidth={5}
        strokeLinecap="round"
      />,
    );
  }
  return (
    <>
      <path
        d={bandPath(0, R, 224, 288, -90.5, -59.5)}
        fill={COLORS.bed}
        stroke={COLORS.bedEdge}
        strokeWidth={1.5}
      />
      <path
        d={bandPath(0, -R, 224, 288, 59.5, 90.5)}
        fill={COLORS.bed}
        stroke={COLORS.bedEdge}
        strokeWidth={1.5}
      />
      <path
        d={bandPath(0, R, 231, 281, -89.2, -60.8)}
        fill={COLORS.deck}
      />
      <path
        d={bandPath(0, -R, 231, 281, 60.8, 89.2)}
        fill={COLORS.deck}
      />
      <rect
        x={-6}
        y={-30}
        width={78}
        height={60}
        rx={10}
        fill={COLORS.bed}
        stroke={COLORS.bedEdge}
        strokeWidth={1.5}
      />
      <rect x={0} y={-23} width={62} height={46} rx={7} fill={COLORS.deck} />
      {ties}
      {[20, -20].map((dy) => (
        <g key={dy}>
          <path
            d={polyline(arcPoints(0, R, R + dy, -89.5, -60.5))}
            fill="none"
            stroke={COLORS.rail}
            strokeWidth={9}
            strokeLinecap="round"
          />
          <path
            d={polyline(arcPoints(0, -R, R + dy, 60.5, 89.5))}
            fill="none"
            stroke={COLORS.rail}
            strokeWidth={9}
            strokeLinecap="round"
          />
        </g>
      ))}
      <path
        d={polyline(arcPoints(0, R, R, -90, -60))}
        fill="none"
        stroke={state === 0 ? '#f2b705' : 'transparent'}
        strokeWidth={15}
        opacity={0.6}
        strokeLinecap="round"
      />
      <path
        d={polyline(arcPoints(0, -R, R, 60, 90))}
        fill="none"
        stroke={state === 1 ? '#f2b705' : 'transparent'}
        strokeWidth={15}
        opacity={0.6}
        strokeLinecap="round"
      />
      <g transform={`translate(30 0) rotate(${state === 0 ? 20 : -20})`}>
        <rect
          x={-4}
          y={-6}
          width={52}
          height={12}
          rx={6}
          fill={COLORS.lever}
          stroke={COLORS.leverDark}
          strokeWidth={1.5}
        />
        <circle cx={0} cy={0} r={9} fill={COLORS.lever} stroke={COLORS.leverDark} strokeWidth={2} />
        <circle cx={0} cy={0} r={3} fill="#fff2ec" />
      </g>
      <Tab x={0} y={0} h={0} />
      <Tab x={MM.straight} y={MM.curveLateral} h={MM.curveTurn - 90} />
      <Tab x={MM.straight} y={-MM.curveLateral} h={-MM.curveTurn + 90} />
    </>
  );
}

export interface PieceShapeProps {
  kind: PartKind;
  switchState?: 0 | 1;
  bridgeSpan?: number;
  selected?: boolean;
}

/**
 * Локальная отрисовка детали. Координаты — «математические» (y вверх),
 * родительская группа обязана содержать scale(1,−1).
 */
export function PieceShape({
  kind,
  switchState = 0,
  bridgeSpan = 0,
  selected,
}: PieceShapeProps) {
  return (
    <g>
      {selected && (
        <g opacity={0.55}>
          {kind === 'switch' ? (
            <>
              <path
                d={polyline(arcPoints(0, MM.curveRadius, MM.curveRadius, -91, -59))}
                fill="none"
                stroke="#f2b705"
                strokeWidth={26}
                strokeLinecap="round"
              />
              <path
                d={polyline(arcPoints(0, -MM.curveRadius, MM.curveRadius, 59, 91))}
                fill="none"
                stroke="#f2b705"
                strokeWidth={26}
                strokeLinecap="round"
              />
            </>
          ) : kind === 'crossing' ? (
            <g stroke="#f2b705" strokeWidth={26} strokeLinecap="round">
              <line
                x1={-MM.crossingLeg}
                y1={0}
                x2={MM.crossingLeg}
                y2={0}
              />
              <line
                x1={-MM.crossingLeg * Math.cos((MM.crossingAngle * Math.PI) / 180)}
                y1={-MM.crossingLeg * Math.sin((MM.crossingAngle * Math.PI) / 180)}
                x2={MM.crossingLeg * Math.cos((MM.crossingAngle * Math.PI) / 180)}
                y2={MM.crossingLeg * Math.sin((MM.crossingAngle * Math.PI) / 180)}
              />
            </g>
          ) : (
            <path
              d={
                kind === 'curve'
                  ? polyline(arcPoints(0, MM.curveRadius, MM.curveRadius, -90, -60))
                  : `M 0 0 L ${kind === 'bridge' ? bridgeLength(bridgeSpan) : MM.straight} 0`
              }
              fill="none"
              stroke="#f2b705"
              strokeWidth={26}
              strokeLinecap="round"
              opacity={kind === 'curve' ? 1 : 1}
            />
          )}
        </g>
      )}
      {kind === 'straight' && <StraightShape level={false} />}
      {kind === 'level' && <StraightShape level />}
      {kind === 'curve' && <CurveShape />}
      {kind === 'switch' && <SwitchShape state={switchState} />}
      {kind === 'crossing' && <CrossingShape />}
      {kind === 'bridge' && <BridgeShape span={bridgeSpan} />}
    </g>
  );
}

/** Невидимая широкая линия для попадания пальцем по детали. */
export function HitPath({
  kind,
  bridgeSpan = 0,
}: {
  kind: PartKind;
  bridgeSpan?: number;
}) {
  if (kind === 'switch') {
    return (
      <g fill="none" stroke="transparent" strokeWidth={64} pointerEvents="stroke">
        <path d={polyline(arcPoints(0, MM.curveRadius, MM.curveRadius, -90, -60))} />
        <path d={polyline(arcPoints(0, -MM.curveRadius, MM.curveRadius, 60, 90))} />
      </g>
    );
  }
  if (kind === 'crossing') {
    const c = Math.cos((MM.crossingAngle * Math.PI) / 180);
    const s = Math.sin((MM.crossingAngle * Math.PI) / 180);
    return (
      <g fill="none" stroke="transparent" strokeWidth={64} pointerEvents="stroke">
        <line x1={-MM.crossingLeg} y1={0} x2={MM.crossingLeg} y2={0} />
        <line
          x1={-MM.crossingLeg * c}
          y1={-MM.crossingLeg * s}
          x2={MM.crossingLeg * c}
          y2={MM.crossingLeg * s}
        />
      </g>
    );
  }
  return (
    <path
      d={
        kind === 'curve'
          ? polyline(arcPoints(0, MM.curveRadius, MM.curveRadius, -90, -60))
          : `M 0 0 L ${kind === 'bridge' ? bridgeLength(bridgeSpan) : MM.straight} 0`
      }
      fill="none"
      stroke="transparent"
      strokeWidth={64}
      pointerEvents="stroke"
    />
  );
}

export const PART_ICON_VIEWBOX: Record<PartKind, string> = {
  straight: '-16 -42 160 84',
  level: '-22 -92 172 184',
  curve: '-16 -84 160 92',
  switch: '-16 -80 160 160',
  crossing: '-72 -72 144 144',
  bridge: '-18 -56 430 112',
};

export function PartIcon({
  kind,
  width = 76,
  height = 46,
}: {
  kind: PartKind;
  width?: number;
  height?: number;
}) {
  return (
    <svg
      viewBox={PART_ICON_VIEWBOX[kind]}
      width={width}
      height={height}
      aria-hidden="true"
      className="part-icon"
    >
      <g transform="scale(1,-1)">
        <PieceShape kind={kind} />
      </g>
    </svg>
  );
}
