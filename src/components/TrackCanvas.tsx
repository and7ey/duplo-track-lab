import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  toWorld,
  pointAlong,
  pathLength,
  worldPath,
  type Vec,
} from '../domain/geometry';
import type { LayoutModel, PieceModel } from '../domain/types';
import type { LayoutCheck } from '../domain/verify';
import { HitPath, PieceShape } from './PieceShape';

interface Size {
  w: number;
  h: number;
}

interface ViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface TrackCanvasProps {
  layout: LayoutModel;
  check: LayoutCheck;
  numbers: boolean;
  showRoute: boolean;
  playing: boolean;
  selected: number | null;
  onSelect: (id: number | null) => void;
  onTogglePlay: () => void;
}

const SPEED_MM_S = 420;

function fitView(layout: LayoutModel, size: Size): ViewBox {
  const { bbox } = layout;
  const w = Math.max(200, bbox.maxX - bbox.minX);
  const h = Math.max(200, bbox.maxY - bbox.minY);
  const pad = 0.08;
  const targetAspect = size.w / Math.max(1, size.h);
  let vw = w * (1 + pad * 2);
  let vh = h * (1 + pad * 2);
  if (vw / vh < targetAspect) vw = vh * targetAspect;
  else vh = vw / targetAspect;
  return {
    x: (bbox.minX + bbox.maxX) / 2 - vw / 2,
    y: -(bbox.minY + bbox.maxY) / 2 - vh / 2,
    w: vw,
    h: vh,
  };
}

function clampView(v: ViewBox, layout: LayoutModel): ViewBox {
  const { bbox } = layout;
  const layoutW = Math.max(200, bbox.maxX - bbox.minX);
  const layoutH = Math.max(200, bbox.maxY - bbox.minY);
  const minW = 180;
  const maxW = Math.max(layoutW, layoutH) * 3.2;
  const w = Math.max(minW, Math.min(maxW, v.w));
  const ratio = w / v.w;
  return {
    x: v.x + (v.w - w) / 2,
    y: v.y + (v.h - v.h * ratio) / 2,
    w,
    h: v.h * ratio,
  };
}

function pieceLabelPos(piece: PieceModel): Vec {
  switch (piece.kind) {
    case 'curve':
      return toWorld(piece, { x: 66, y: 8.6 });
    case 'switch':
      return toWorld(piece, { x: 54, y: 0 });
    default:
      return toWorld(piece, { x: 64, y: 0 });
  }
}

function TrainShape() {
  return (
    <g>
      <ellipse cx={-4} cy={0} rx={56} ry={34} fill="#1d2a44" opacity={0.12} />
      {/* вагон */}
      <rect x={-48} y={-24} width={96} height={48} rx={12} fill="#2a9d8f" stroke="#1f7c71" strokeWidth={2} />
      <rect x={-40} y={-17} width={34} height={26} rx={5} fill="#eaf6f4" />
      <rect x={2} y={-17} width={38} height={26} rx={5} fill="#eaf6f4" />
      <rect x={-44} y={-26} width={88} height={9} rx={4} fill="#f2b705" />
      {/* труба и кабина */}
      <rect x={16} y={-40} width={22} height={18} rx={5} fill="#e14b3b" />
      <rect x={22} y={-49} width={10} height={14} rx={3} fill="#1d2a44" />
      <circle cx={-30} cy={26} r={10} fill="#1d2a44" />
      <circle cx={-30} cy={26} r={4} fill="#8792a6" />
      <circle cx={18} cy={26} r={10} fill="#1d2a44" />
      <circle cx={18} cy={26} r={4} fill="#8792a6" />
      <circle cx={44} cy={-4} r={5} fill="#fff4c2" />
      <circle cx={-52} cy={-6} r={4} fill="#e14b3b" />
    </g>
  );
}

export function TrackCanvas({
  layout,
  check,
  numbers,
  showRoute,
  playing,
  selected,
  onSelect,
  onTogglePlay,
}: TrackCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<Size>({ w: 800, h: 600 });
  const [view, setView] = useState<ViewBox>(() =>
    fitView(layout, { w: 800, h: 600 }),
  );
  const [train, setTrain] = useState<{ x: number; y: number; angle: number }>({
    x: 0,
    y: 0,
    angle: 0,
  });
  const distanceRef = useRef(0);
  const switchStatesRef = useRef<Map<number, 0 | 1>>(new Map());
  const [, forceSwitchRender] = useState(0);
  const pointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const downPiece = useRef<number | null>(null);
  const gesture = useRef<{
    view: ViewBox;
    center: { x: number; y: number };
    dist: number;
    start: { x: number; y: number };
    moved: boolean;
  } | null>(null);
  const movedRef = useRef(false);

  const scale = size.w / Math.max(1, view.w);

  /* -------------------------------------------------- размеры и вписывание */
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(320, rect.width);
      const h = Math.max(300, rect.height);
      setSize({ w, h });
      setView(fitView(layout, { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [layout]);

  useEffect(() => {
    setView(fitView(layout, size));
    // Небольшой сдвиг от стыка, чтобы поезд не закрывал номера деталей.
    distanceRef.current = check.routeLength * 0.018;
    switchStatesRef.current = new Map();
    const t = distanceRef.current / Math.max(1, check.routeLength);
    const p = pointAlong(check.routePoints, t);
    setTrain({ x: p.p.x, y: p.p.y, angle: p.angle });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.fingerprint]);

  /* ------------------------------------------------------------- анимация */
  const switchEvents = useMemo(() => {
    const events: { dist: number; piece: number; state: 0 | 1 }[] = [];
    let dist = 0;
    for (const tr of check.route) {
      const piece = layout.pieces[tr.piece];
      if (piece.kind === 'switch') {
        if (tr.from === 'stem') {
          events.push({ dist, piece: piece.id, state: tr.to === 'l' ? 0 : 1 });
        } else {
          events.push({ dist, piece: piece.id, state: tr.from === 'l' ? 0 : 1 });
        }
      }
      dist += pathLength(worldPath(piece, tr.from, tr.to));
    }
    return events;
  }, [check, layout.pieces]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    let lastRender = 0;
    const total = Math.max(1, check.routeLength);
    const tick = (now: number) => {
      const dt = Math.min(80, now - last);
      last = now;
      distanceRef.current =
        (distanceRef.current + (dt / 1000) * SPEED_MM_S) % total;
      const t = distanceRef.current / total;
      const p = pointAlong(check.routePoints, t);
      if (now - lastRender > 33) {
        lastRender = now;
        setTrain({ x: p.p.x, y: p.p.y, angle: p.angle });
      }
      let changed = false;
      for (const ev of switchEvents) {
        if (ev.dist <= distanceRef.current) {
          if (switchStatesRef.current.get(ev.piece) !== ev.state) {
            switchStatesRef.current.set(ev.piece, ev.state);
            changed = true;
          }
        }
      }
      if (changed) forceSwitchRender((n) => n + 1);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, check, switchEvents]);

  useEffect(() => {
    if (!playing) {
      const p = pointAlong(check.routePoints, distanceRef.current / Math.max(1, check.routeLength));
      setTrain({ x: p.p.x, y: p.p.y, angle: p.angle });
    }
  }, [playing, check]);

  /* ------------------------------------------------------- жесты и масштаб */
  const viewRef = useRef(view);
  viewRef.current = view;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current;
      const rect = el.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      const factor = Math.exp(e.deltaY * 0.0012);
      const nextW = Math.max(180, Math.min(v.w * 3.4, v.w * factor));
      const k = nextW / v.w;
      setView(
        clampView(
          {
            x: v.x + px * v.w - px * nextW,
            y: v.y + py * v.h - py * v.h * k,
            w: nextW,
            h: v.h * k,
          },
          layoutRef.current,
        ),
      );
    };
    el.addEventListener('wheel', handler, { passive: false });
    return () => el.removeEventListener('wheel', handler);
  }, []);

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    svgRef.current?.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    movedRef.current = false;
    const pieceEl = (e.target as Element).closest?.('[data-piece]');
    downPiece.current =
      pointers.current.size === 1 && pieceEl
        ? Number(pieceEl.getAttribute('data-piece'))
        : null;
    const pts = [...pointers.current.values()];
    if (pts.length === 1) {
      gesture.current = {
        view,
        center: { ...pts[0] },
        dist: 0,
        start: { ...pts[0] },
        moved: false,
      };
    } else if (pts.length === 2) {
      downPiece.current = null;
      const [a, b] = pts;
      gesture.current = {
        view,
        center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        start: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        moved: true,
      };
    }
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const g = gesture.current;
    if (!g) return;

    if (pts.length === 1) {
      const dxPx = e.clientX - g.start.x;
      const dyPx = e.clientY - g.start.y;
      if (Math.hypot(dxPx, dyPx) > 4) {
        movedRef.current = true;
        g.moved = true;
      }
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return;
      setView({
        ...g.view,
        x: g.view.x - (dxPx / rect.width) * g.view.w,
        y: g.view.y - (dyPx / rect.height) * g.view.h,
      });
    } else if (pts.length >= 2) {
      movedRef.current = true;
      const [a, b] = pts;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return;
      const ratio = g.dist > 0 ? g.dist / Math.max(1, dist) : 1;
      const nextW = Math.max(180, Math.min(g.view.w * 4, g.view.w * ratio));
      const k = nextW / g.view.w;
      const nextH = g.view.h * k;
      // Точка между пальцами в начале жеста остаётся под пальцами.
      const ax =
        ((g.center.x - rect.left) / rect.width) * g.view.w + g.view.x;
      const ay =
        ((g.center.y - rect.top) / rect.height) * g.view.h + g.view.y;
      setView(
        clampView(
          {
            x: ax - ((mid.x - rect.left) / rect.width) * nextW,
            y: ay - ((mid.y - rect.top) / rect.height) * nextH,
            w: nextW,
            h: nextH,
          },
          layout,
        ),
      );
    }
  };

  const endPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const wasTap = !movedRef.current;
    const tapped = downPiece.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) {
      gesture.current = null;
      downPiece.current = null;
      if (wasTap) {
        onSelect(tapped !== null && tapped === selected ? null : tapped);
      }
    } else if (pointers.current.size === 1) {
      const [remaining] = [...pointers.current.values()];
      gesture.current = {
        view: viewRef.current,
        center: { ...remaining },
        dist: 0,
        start: { ...remaining },
        moved: movedRef.current,
      };
    }
  };

  const zoomBy = (factor: number) => {
    const cx = view.x + view.w / 2;
    const cy = view.y + view.h / 2;
    const nextW = Math.max(180, Math.min(view.w * 3.4, view.w * factor));
    const k = nextW / view.w;
    setView(
      clampView(
        {
          x: cx - nextW / 2,
          y: cy - (view.h * k) / 2,
          w: nextW,
          h: view.h * k,
        },
        layout,
      ),
    );
  };

  const fit = () => setView(fitView(layout, size));

  /* ------------------------------------------------------------ разметка */
  const routePath = useMemo(() => {
    if (!check.routePoints.length) return '';
    return check.routePoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${(-p.y).toFixed(1)}`)
      .join(' ');
  }, [check.routePoints]);

  const joints = layout.joints;
  const showNumbers = numbers && scale > 0.28;
  const showJointNumbers = scale > 0.55;
  const px = (v: number) => v / Math.max(0.05, scale);

  const trainAngle = -train.angle;
  const scaleBar = useMemo(() => {
    const raw = view.w * 0.16;
    const steps = [100, 200, 300, 500, 1000, 2000];
    const len = steps.find((s) => s >= raw) ?? 2000;
    return len;
  }, [view.w]);

  return (
    <div className="canvas-wrap" ref={wrapRef}>
      <svg
        ref={svgRef}
        className="track-svg"
        role="img"
        aria-label={`Схема трека «${layout.name}», ${layout.total} деталей. Можно приближать двумя пальцами, сдвигать и нажимать на детали.`}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onDoubleClick={(e) => {
          const rect = svgRef.current?.getBoundingClientRect();
          if (!rect) return;
          const px = (e.clientX - rect.left) / rect.width;
          const py = (e.clientY - rect.top) / rect.height;
          const nextW = Math.max(180, view.w / 1.6);
          const k = nextW / view.w;
          setView(
            clampView(
              {
                x: view.x + px * view.w - px * nextW,
                y: view.y + py * view.h - py * view.h * k,
                w: nextW,
                h: view.h * k,
              },
              layout,
            ),
          );
        }}
      >
        <defs>
          <pattern
            id="duplo-grid"
            width="128"
            height="128"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 128 0 L 0 0 0 128"
              fill="none"
              stroke="#e7dfcd"
              strokeWidth="2"
            />
            <circle cx="0" cy="0" r="4" fill="#e2d8c2" />
          </pattern>
          <filter id="soft-shadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="7" stdDeviation="7" floodColor="#1d2a44" floodOpacity="0.16" />
          </filter>
          <marker
            id="route-arrow"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#2a9d8f" opacity="0.8" />
          </marker>
        </defs>

        <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="#fbf7ec" />
        <rect
          x={view.x}
          y={view.y}
          width={view.w}
          height={view.h}
          fill="url(#duplo-grid)"
        />

        <g filter="url(#soft-shadow)">
          {layout.pieces.map((piece) => {
            const animState = switchStatesRef.current.get(piece.id);
            const state = animState ?? piece.switchState;
            return (
              <g
                key={piece.id}
                transform={`translate(${piece.x} ${-piece.y}) rotate(${-piece.heading}) scale(1,-1)`}
                className="piece-group"
                data-piece={piece.id}
              >
                <PieceShape
                  kind={piece.kind}
                  switchState={state}
                  selected={selected === piece.id}
                />
                <HitPath kind={piece.kind} />
              </g>
            );
          })}
        </g>

        {showRoute && routePath && (
          <path
            d={routePath}
            fill="none"
            stroke="#2a9d8f"
            strokeWidth={px(4)}
            strokeDasharray={`${px(8)} ${px(8)}`}
            opacity={playing ? 0.15 : 0.46}
            markerMid="url(#route-arrow)"
            pointerEvents="none"
          />
        )}

        <g pointerEvents="none">
          {joints.map((j, i) => (
            <g key={j.id} transform={`translate(${j.x} ${-j.y})`}>
              <circle
                r={px(showJointNumbers ? 6.5 : 5.2)}
                fill="#fffdf7"
                stroke="#c59a24"
                strokeWidth={px(1.6)}
              />
              <circle r={px(1.8)} fill="#c59a24" />
              {showJointNumbers && (
                <text
                  y={px(-13)}
                  textAnchor="middle"
                  fontSize={px(11)}
                  fontWeight={700}
                  fill="#8a6410"
                  fontFamily="Nunito, sans-serif"
                >
                  {i + 1}
                </text>
              )}
            </g>
          ))}
        </g>

        {showNumbers && (
          <g pointerEvents="none">
            {layout.pieces.map((piece) => {
              const p = pieceLabelPos(piece);
              return (
                <g key={piece.id} transform={`translate(${p.x} ${-p.y})`}>
                  <circle
                    r={px(9.5)}
                    fill={piece.kind === 'switch' ? '#e14b3b' : '#24324d'}
                    stroke="#fff"
                    strokeWidth={px(1.8)}
                    opacity={0.94}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={px(10.5)}
                    fontWeight={800}
                    fill="#fff"
                    fontFamily="Nunito, sans-serif"
                  >
                    {piece.id + 1}
                  </text>
                </g>
              );
            })}
          </g>
        )}

        <g pointerEvents="none" data-train="true">
          <g
            transform={`translate(${train.x} ${-train.y}) rotate(${trainAngle}) scale(1,-1)`}
          >
            <TrainShape />
          </g>
        </g>

        <g pointerEvents="none" opacity={0.85}>
          <line
            x1={view.x + view.w * 0.04}
            y1={view.y + view.h * 0.94}
            x2={view.x + view.w * 0.04 + scaleBar}
            y2={view.y + view.h * 0.94}
            stroke="#24324d"
            strokeWidth={px(3)}
            strokeLinecap="round"
          />
          <text
            x={view.x + view.w * 0.04 + scaleBar / 2}
            y={view.y + view.h * 0.94 - px(9)}
            textAnchor="middle"
            fontSize={px(11)}
            fill="#24324d"
            fontFamily="Nunito, sans-serif"
            fontWeight={700}
          >
            {scaleBar >= 1000 ? `${scaleBar / 1000} м` : `${scaleBar} мм`}
          </text>
        </g>
      </svg>

      <div className="canvas-controls">
        <button
          type="button"
          className="canvas-btn"
          aria-label="Приблизить"
          onClick={() => zoomBy(1 / 1.3)}
        >
          +
        </button>
        <button
          type="button"
          className="canvas-btn"
          aria-label="Отдалить"
          onClick={() => zoomBy(1.3)}
        >
          −
        </button>
        <button type="button" className="canvas-btn wide" onClick={fit}>
          Весь трек
        </button>
        <button
          type="button"
          className={`canvas-btn play ${playing ? 'is-on' : ''}`}
          onClick={onTogglePlay}
        >
          {playing ? '❚❚' : '▶'} {playing ? 'Пауза' : 'Поехали'}
        </button>
      </div>
    </div>
  );
}
