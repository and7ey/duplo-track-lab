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
  bridgeLength,
  type Vec,
} from '../domain/geometry';
import type { LayoutModel, PieceModel } from '../domain/types';
import {
  nextStateAfter,
  nextStepForState,
  routeForSwitchStates,
  type DirectedState,
  type Traversal,
} from '../domain/verify';
import { countUnit, layoutName, t, type Lang } from '../i18n';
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
  lang: Lang;
  layout: LayoutModel;
  numbers: boolean;
  showRoute: boolean;
  playing: boolean;
  selected: number | null;
  onSelect: (id: number | null) => void;
  onToggleSwitch: (id: number) => void;
  onTogglePlay: () => void;
}

const SPEED_MM_S = 420;

interface CurrentTraversal {
  piece: number;
  from: string;
  to: string;
  points: Vec[];
  length: number;
  progress: number;
  next: DirectedState;
}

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
    case 'crossing':
      return toWorld(piece, { x: 0, y: 0 });
    case 'bridge':
      return toWorld(piece, {
        x: bridgeLength(piece.bridgeSpan) / 2,
        y: 0,
      });
    default:
      return toWorld(piece, { x: 64, y: 0 });
  }
}

/**
 * Паровозик в виде сверху: симметричный корпус, котёл, кабина с пупырышками
 * DUPLO, колёса по бокам. Локальные координаты — нос смотрит в +x.
 */
function TrainShape() {
  const studs = [
    [-45, -10],
    [-45, 10],
    [-30, -10],
    [-30, 10],
    [-15, -10],
    [-15, 10],
  ];
  return (
    <g>
      <ellipse cx={-2} cy={5} rx={66} ry={29} fill="#1d2a44" opacity={0.18} />
      {/* тележка / рама */}
      <rect
        x={-58}
        y={-23}
        width={120}
        height={46}
        rx={14}
        fill="#24324d"
        stroke="#fffdf7"
        strokeWidth={2.5}
      />
      {/* котёл */}
      <rect x={2} y={-17} width={48} height={34} rx={12} fill="#e14b3b" />
      <rect x={10} y={-12} width={32} height={24} rx={9} fill="#f26a4f" />
      <circle cx={40} cy={0} r={9} fill="#24324d" />
      <circle cx={40} cy={0} r={5} fill="#8792a6" />
      <circle cx={40} cy={0} r={2} fill="#d7dde6" />
      {/* кабина */}
      <rect x={-58} y={-20} width={54} height={40} rx={10} fill="#f2b705" stroke="#c89605" strokeWidth={2} />
      <rect x={-52} y={-14} width={42} height={28} rx={7} fill="#ffd95a" />
      {studs.map(([x, y]) => (
        <g key={`${x}:${y}`}>
          <circle cx={x} cy={y} r={5} fill="#f7c93d" stroke="#c89605" strokeWidth={1.4} />
          <circle cx={x - 1} cy={y - 1} r={1.8} fill="#fff2b8" />
        </g>
      ))}
      {/* труба сверху, ближе к носу */}
      <circle cx={26} cy={0} r={8} fill="#1d2a44" />
      <circle cx={26} cy={0} r={4} fill="#59647a" />
      {/* передние фары */}
      <circle cx={51} cy={-13} r={3.5} fill="#fff4c2" />
      <circle cx={51} cy={13} r={3.5} fill="#fff4c2" />
      {/* колёса, выглядывающие по бокам */}
      {[-38, -12, 24, 46].map((x) => (
        <g key={`w${x}`}>
          <rect x={x - 7} y={-27} width={14} height={7} rx={3} fill="#111a2c" />
          <rect x={x - 7} y={20} width={14} height={7} rx={3} fill="#111a2c" />
        </g>
      ))}
      {/* сцепка */}
      <rect x={59} y={-5} width={9} height={10} rx={3} fill="#111a2c" />
      <rect x={-67} y={-5} width={9} height={10} rx={3} fill="#111a2c" />
    </g>
  );
}

export function TrackCanvas({
  lang,
  layout,
  numbers,
  showRoute,
  playing,
  selected,
  onSelect,
  onToggleSwitch,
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
  const [notice, setNotice] = useState<string | null>(null);
  const [trainOnBridge, setTrainOnBridge] = useState(false);
  const noticeTimer = useRef(0);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const activeRoute = useMemo(() => {
    const initial = routeForSwitchStates(layout.pieces, layout.joints, {
      piece: 0,
      entry: layout.startEntry,
    });
    // Не паркуем поезд на пересечении или стрелке: начинаем цикл с
    // обычной кривой/прямой на дальней стороне, чтобы было видно всю форму.
    const mid = Math.floor(initial.route.length / 2);
    const eligible = (tr: Traversal) => {
      const kind = layout.pieces[tr.piece]?.kind;
      return kind !== 'crossing' && kind !== 'switch';
    };
    let idx = initial.route.findIndex(
      (tr, i) => i >= mid && eligible(tr),
    );
    if (idx < 0) idx = initial.route.findIndex(eligible);
    if (idx <= 0) return initial;
    const start = initial.route[idx];
    return routeForSwitchStates(layout.pieces, layout.joints, {
      piece: start.piece,
      entry: start.from,
    });
  }, [layout]);
  const currentRef = useRef<CurrentTraversal | null>(null);
  const lastRouteRef = useRef<typeof activeRoute | null>(null);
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
    // Вписываем только при новой форме, а не при каждом переключении стрелки.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.fingerprint]);

  const applyCurrent = (cur: CurrentTraversal, progress: number) => {
    const p = pointAlong(cur.points, progress);
    setTrain({ x: p.p.x, y: p.p.y, angle: p.angle });
    setTrainOnBridge(layoutRef.current.pieces[cur.piece]?.kind === 'bridge');
  };

  const makeCurrentFromTraversal = (
    tr: Traversal,
    progress: number,
  ): CurrentTraversal | null => {
    const piece = layoutRef.current.pieces[tr.piece];
    if (!piece) return null;
    const next = nextStateAfter(tr.piece, tr.to, layoutRef.current.joints);
    if (!next) return null;
    const points = worldPath(piece, tr.from, tr.to);
    return {
      piece: tr.piece,
      from: tr.from,
      to: tr.to,
      points,
      length: Math.max(1, pathLength(points)),
      progress,
      next,
    };
  };

  const resetToActiveRoute = () => {
    const first = activeRoute.route[0];
    if (!first) {
      currentRef.current = null;
      return;
    }
    // Ставим поезд в середину первой детали, чтобы он не закрывал
    // пересечение или стрелку на стыке.
    const cur = makeCurrentFromTraversal(first, 0.48);
    currentRef.current = cur;
    if (cur) applyCurrent(cur, cur.progress);
  };

  // При смене формы или переключении стрелки в паузе показываем маршрут,
  // соответствующий новому положению. На ходу поезд не откатываем.
  useEffect(() => {
    if (playing) {
      lastRouteRef.current = activeRoute;
      return;
    }
    if (!currentRef.current || lastRouteRef.current !== activeRoute) {
      resetToActiveRoute();
      lastRouteRef.current = activeRoute;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoute, playing, layout.fingerprint]);

  /* ------------------------------------------------------------- анимация */
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    let lastRender = 0;
    const tick = (now: number) => {
      const dt = Math.min(80, now - last);
      last = now;
      let cur = currentRef.current;
      if (!cur) {
        resetToActiveRoute();
        cur = currentRef.current;
      }
      if (cur) {
        cur.progress += (dt / 1000) * SPEED_MM_S / cur.length;
        while (cur.progress >= 1) {
          const carry = cur.progress - 1;
          const step = nextStepForState(
            cur.next,
            layoutRef.current.pieces,
            layoutRef.current.joints,
          );
          if (!step) {
            cur.progress = 0;
            break;
          }
          const piece = layoutRef.current.pieces[cur.next.piece];
          if (!piece) break;
          const points = worldPath(piece, step.from, step.to);
          const nextCur: CurrentTraversal = {
            piece: cur.next.piece,
            from: step.from,
            to: step.to,
            points,
            length: Math.max(1, pathLength(points)),
            progress: carry,
            next: step.next,
          };
          currentRef.current = nextCur;
          cur = nextCur;
        }
        if (now - lastRender > 33) {
          lastRender = now;
          applyCurrent(cur, cur.progress);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, layout.fingerprint]);

  useEffect(
    () => () => {
      window.clearTimeout(noticeTimer.current);
    },
    [],
  );

  useEffect(() => {
    setNotice(null);
  }, [lang]);

  /* ------------------------------------------------------- жесты и масштаб */
  const viewRef = useRef(view);
  viewRef.current = view;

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
        const piece =
          tapped !== null ? layout.pieces[tapped] : undefined;
        if (piece?.kind === 'switch') {
          const next = piece.switchState === 0 ? 1 : 0;
          setNotice(
            t(lang, 'switch.notice', {
              n: piece.id + 1,
              branch: t(lang, next === 0 ? 'switch.left' : 'switch.right'),
            }),
          );
          window.clearTimeout(noticeTimer.current);
          noticeTimer.current = window.setTimeout(() => setNotice(null), 2400);
          onSelect(tapped);
          onToggleSwitch(tapped!);
        } else {
          onSelect(tapped !== null && tapped === selected ? null : tapped);
        }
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
    if (!activeRoute.points.length) return '';
    return activeRoute.points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${(-p.y).toFixed(1)}`)
      .join(' ');
  }, [activeRoute.points]);

  const joints = layout.joints;
  const showNumbers = numbers && scale > 0.28;
  const showJointNumbers = scale > 0.55;
  const px = (v: number) => v / Math.max(0.05, scale);

  const underBridge = (x: number, y: number): boolean =>
    layout.pieces.some((piece) => {
      if (piece.kind !== 'bridge') return false;
      const dx = x - piece.x;
      const dy = y - piece.y;
      const a = (-piece.heading * Math.PI) / 180;
      const lx = dx * Math.cos(a) - dy * Math.sin(a);
      const ly = dx * Math.sin(a) + dy * Math.cos(a);
      return (
        lx > 6 &&
        lx < bridgeLength(piece.bridgeSpan) - 6 &&
        Math.abs(ly) < 33
      );
    });

  const jointUnderBridge = (joint: (typeof joints)[number]): boolean => {
    if (
      layout.pieces[joint.a.piece]?.kind === 'bridge' ||
      layout.pieces[joint.b.piece]?.kind === 'bridge'
    ) {
      return false;
    }
    return underBridge(joint.x, joint.y);
  };

  const trainAngle = -train.angle;
  const renderPiece = (piece: PieceModel) => (
    <g
      key={piece.id}
      transform={`translate(${piece.x} ${-piece.y}) rotate(${-piece.heading}) scale(1,-1)`}
      className="piece-group"
      data-piece={piece.id}
      data-kind={piece.kind}
    >
      <PieceShape
        kind={piece.kind}
        switchState={piece.switchState}
        bridgeSpan={piece.bridgeSpan}
        selected={selected === piece.id}
      />
      <HitPath kind={piece.kind} bridgeSpan={piece.bridgeSpan} />
    </g>
  );
  const trainNode = (
    <g
      pointerEvents="none"
      data-train="true"
      data-layer={trainOnBridge ? 'over-bridge' : 'under-bridge'}
    >
      <g
        transform={`translate(${train.x} ${-train.y}) rotate(${trainAngle}) scale(1,-1)`}
      >
        <g transform="scale(1.18)">
          <TrainShape />
        </g>
      </g>
    </g>
  );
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
        aria-label={t(lang, 'canvas.aria', {
          name: layoutName(lang, layout.nameKey, layout.name),
          n: countUnit(lang, layout.total, 'piece'),
        })}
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
          {layout.pieces
            .filter((piece) => piece.kind !== 'bridge')
            .map(renderPiece)}
        </g>

        {!trainOnBridge && trainNode}

        <g filter="url(#soft-shadow)">
          {layout.pieces
            .filter((piece) => piece.kind === 'bridge')
            .map(renderPiece)}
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
          {joints
            .filter((j) => !jointUnderBridge(j))
            .map((j, i) => (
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
            {layout.pieces
              .filter((piece) => {
                if (piece.kind === 'bridge') return true;
                const p = pieceLabelPos(piece);
                return !underBridge(p.x, p.y);
              })
              .map((piece) => {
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

        {trainOnBridge && trainNode}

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
            {scaleBar >= 1000
              ? `${scaleBar / 1000} ${t(lang, 'canvas.m')}`
              : `${scaleBar} ${t(lang, 'canvas.mm')}`}
          </text>
        </g>
      </svg>

      {notice && (
        <div className="canvas-toast" role="status">
          {notice}
        </div>
      )}

      <div className="canvas-controls">
        <button
          type="button"
          className="canvas-btn"
          aria-label={t(lang, 'canvas.zoomIn')}
          onClick={() => zoomBy(1 / 1.3)}
        >
          +
        </button>
        <button
          type="button"
          className="canvas-btn"
          aria-label={t(lang, 'canvas.zoomOut')}
          onClick={() => zoomBy(1.3)}
        >
          −
        </button>
        <button type="button" className="canvas-btn wide" onClick={fit}>
          {t(lang, 'canvas.fit')}
        </button>
        <button
          type="button"
          className={`canvas-btn play ${playing ? 'is-on' : ''}`}
          onClick={onTogglePlay}
        >
          {playing ? '❚❚' : '▶'}{' '}
          {playing ? t(lang, 'canvas.pause') : t(lang, 'canvas.go')}
        </button>
      </div>
    </div>
  );
}
