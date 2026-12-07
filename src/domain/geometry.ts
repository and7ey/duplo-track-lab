/**
 * Точная геометрия рельсов LEGO DUPLO (современная серая система).
 *
 * Все размеры в миллиметрах. Единицы измерения и углы взяты из обмеров
 * duplo-schienen.de, onemetre.net и каталога Trackplanner:
 *   - прямая 6377: 128 мм между замками (8 шипов по 16 мм);
 *   - кривая 6378: 30°, радиус 256 мм по осевой линии;
 *   - стрелка 51943c01: Y-образная, два плеча по 30°/R256 из одного стебля;
 *   - переезд 6391: геометрия прямой 128 мм.
 *
 * Важные свойства, на которых держится генератор:
 *   - 12 кривых = замкнутый круг;
 *   - дуга 30° уходит вперёд ровно на 128 мм и вбок на 256 − 128·√3 ≈ 34.3 мм;
 *   - две стрелки, развёрнутые друг к другу, дают разъезд с параллельными
 *     ветками на расстоянии 2·34.3 ≈ 68.6 мм.
 */

export type PartKind =
  | 'straight'
  | 'curve'
  | 'switch'
  | 'level'
  | 'crossing'
  | 'bridge';

export const MM = {
  straight: 128,
  curveRadius: 256,
  curveTurn: 30,
  curveLateral: 256 - 128 * Math.sqrt(3),
  trackWidth: 64,
  /** Пересечение 6376: два отрезка по 128 мм, пересекающиеся по центру. */
  crossingLeg: 64,
  crossingAngle: 60,
  /** Комплект моста 6392+6393: 2 пандуса и 2 арки = 8 прямых. */
  bridgeLength: 1024,
  /** Половина моста: пандус 320 + арка 192 = 512 мм. */
  bridgeHalf: 512,
  bridgeParts: 4,
  bridgeHeight: 76.8,
} as const;

export function bridgeLength(span = 0): number {
  return MM.bridgeLength + MM.straight * Math.max(0, Math.floor(span));
}

export interface Vec {
  x: number;
  y: number;
}

/** Поза в мировых координатах. h — направление движения в градусах. */
export interface Pose {
  x: number;
  y: number;
  h: number;
}

export interface PortDef {
  id: string;
  x: number;
  y: number;
  /** Направление «наружу» от детали (куда поедет поезд, выходя из порта). */
  h: number;
}

export interface PartDef {
  kind: PartKind;
  label: string;
  plural: string;
  /** Порты в локальной системе детали. */
  ports: PortDef[];
  /** Разворот при проезде из порта A в порт B (для кривой). */
  turn?: number;
}

const STRAIGHT_PORTS: PortDef[] = [
  { id: 'a', x: 0, y: 0, h: 180 },
  { id: 'b', x: MM.straight, y: 0, h: 0 },
];

export const PARTS: Record<PartKind, PartDef> = {
  straight: {
    kind: 'straight',
    label: 'прямая',
    plural: 'прямые',
    ports: STRAIGHT_PORTS,
  },
  level: {
    kind: 'level',
    label: 'переезд',
    plural: 'переезды',
    ports: STRAIGHT_PORTS,
  },
  curve: {
    kind: 'curve',
    label: 'кривая',
    plural: 'кривые',
    ports: [
      { id: 'a', x: 0, y: 0, h: 180 },
      { id: 'b', x: MM.straight, y: MM.curveLateral, h: MM.curveTurn },
    ],
    turn: MM.curveTurn,
  },
  switch: {
    kind: 'switch',
    label: 'стрелка',
    plural: 'стрелки',
    ports: [
      { id: 'stem', x: 0, y: 0, h: 180 },
      { id: 'l', x: MM.straight, y: MM.curveLateral, h: MM.curveTurn },
      { id: 'r', x: MM.straight, y: -MM.curveLateral, h: -MM.curveTurn },
    ],
  },
  crossing: {
    kind: 'crossing',
    label: 'пересечение',
    plural: 'пересечения',
    ports: [
      { id: 'a', x: -MM.crossingLeg, y: 0, h: 180 },
      { id: 'b', x: MM.crossingLeg, y: 0, h: 0 },
      {
        id: 'c',
        x: -MM.crossingLeg * Math.cos((MM.crossingAngle * Math.PI) / 180),
        y: -MM.crossingLeg * Math.sin((MM.crossingAngle * Math.PI) / 180),
        h: 240,
      },
      {
        id: 'd',
        x: MM.crossingLeg * Math.cos((MM.crossingAngle * Math.PI) / 180),
        y: MM.crossingLeg * Math.sin((MM.crossingAngle * Math.PI) / 180),
        h: 60,
      },
    ],
  },
  bridge: {
    kind: 'bridge',
    label: 'мост',
    plural: 'мосты',
    ports: [
      { id: 'a', x: 0, y: 0, h: 180 },
      { id: 'b', x: MM.bridgeLength, y: 0, h: 0 },
    ],
  },
};

export function portDef(kind: PartKind, id: string): PortDef {
  const p = PARTS[kind].ports.find((port) => port.id === id);
  if (!p) throw new Error(`У детали ${kind} нет порта ${id}`);
  return p;
}

export function otherPort(kind: PartKind, id: string): string {
  const ports = PARTS[kind].ports;
  if (ports.length !== 2) {
    throw new Error(`У детали ${kind} больше двух портов`);
  }
  return ports[0].id === id ? ports[1].id : ports[0].id;
}

const RAD = Math.PI / 180;

export function normDeg(deg: number): number {
  const d = deg % 360;
  return d < 0 ? d + 360 : d;
}

export function angleDiff(a: number, b: number): number {
  const d = normDeg(a - b);
  return Math.min(d, 360 - d);
}

export function rotate(x: number, y: number, deg: number): Vec {
  const a = deg * RAD;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: x * c - y * s, y: x * s + y * c };
}

export function distance(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Мировая поза порта для детали, поставленной в (x, y) с поворотом heading. */
export function worldPort(
  kind: PartKind,
  piece: { x: number; y: number; heading: number },
  portId: string,
): Pose {
  const p = portDef(kind, portId);
  const r = rotate(p.x, p.y, piece.heading);
  return {
    x: piece.x + r.x,
    y: piece.y + r.y,
    h: normDeg(p.h + piece.heading),
  };
}

/**
 * Куда встанет деталь, если её порт entry пристыковать к открытому порту cursor.
 * Стыкуются только порты с противоположными направлениями «наружу».
 */
export function placementFromPort(
  kind: PartKind,
  entryPortId: string,
  cursor: Pose,
): { x: number; y: number; heading: number } {
  const entry = portDef(kind, entryPortId);
  const heading = normDeg(cursor.h + 180 - entry.h);
  const r = rotate(entry.x, entry.y, heading);
  return { x: cursor.x - r.x, y: cursor.y - r.y, heading };
}

/** Совпадают ли два порта настолько, что их можно состыковать. */
export function portsMatch(a: Pose, b: Pose, posTol = 0.05): boolean {
  return distance(a, b) <= posTol && angleDiff(a.h, b.h) > 179.5;
}

/* ------------------------------------------------------------------ */
/*  Осевые линии деталей (локальные координаты, y вверх)               */
/* ------------------------------------------------------------------ */

export interface LocalPath {
  from: string;
  to: string;
  points: Vec[];
}

function arcPoints(
  cx: number,
  cy: number,
  radius: number,
  fromDeg: number,
  toDeg: number,
  steps = 12,
): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (fromDeg + ((toDeg - fromDeg) * i) / steps) * RAD;
    out.push({ x: cx + radius * Math.cos(a), y: cy + radius * Math.sin(a) });
  }
  return out;
}

/**
 * Осевые линии всех вариантов проезда через деталь.
 * У стрелки проезд возможен только стебель↔плечо, не плечо↔плечо.
 */
export function localPaths(kind: PartKind, bridgeSpan = 0): LocalPath[] {
  switch (kind) {
    case 'straight':
    case 'level': {
      const a = { x: 0, y: 0 };
      const b = { x: MM.straight, y: 0 };
      return [
        { from: 'a', to: 'b', points: [a, b] },
        { from: 'b', to: 'a', points: [b, a] },
      ];
    }
    case 'bridge': {
      const a = { x: 0, y: 0 };
      const b = { x: bridgeLength(bridgeSpan), y: 0 };
      return [
        { from: 'a', to: 'b', points: [a, b] },
        { from: 'b', to: 'a', points: [b, a] },
      ];
    }
    case 'curve': {
      const pts = arcPoints(0, MM.curveRadius, MM.curveRadius, -90, -60);
      return [
        { from: 'a', to: 'b', points: pts },
        { from: 'b', to: 'a', points: [...pts].reverse() },
      ];
    }
    case 'switch': {
      // Левое плечо — дуга вокруг (0, +R), правое — вокруг (0, −R).
      const left = arcPoints(0, MM.curveRadius, MM.curveRadius, -90, -60);
      const right = arcPoints(0, -MM.curveRadius, MM.curveRadius, 90, 60);
      return [
        { from: 'stem', to: 'l', points: left },
        { from: 'l', to: 'stem', points: [...left].reverse() },
        { from: 'stem', to: 'r', points: right },
        { from: 'r', to: 'stem', points: [...right].reverse() },
      ];
    }
    case 'crossing': {
      const a = PARTS.crossing.ports.find((p) => p.id === 'a')!;
      const b = PARTS.crossing.ports.find((p) => p.id === 'b')!;
      const c = PARTS.crossing.ports.find((p) => p.id === 'c')!;
      const d = PARTS.crossing.ports.find((p) => p.id === 'd')!;
      const p1 = { x: a.x, y: a.y };
      const p2 = { x: b.x, y: b.y };
      const p3 = { x: c.x, y: c.y };
      const p4 = { x: d.x, y: d.y };
      return [
        { from: 'a', to: 'b', points: [p1, p2] },
        { from: 'b', to: 'a', points: [p2, p1] },
        { from: 'c', to: 'd', points: [p3, p4] },
        { from: 'd', to: 'c', points: [p4, p3] },
      ];
    }
  }
}

/** Перевод локальной точки в мировую. */
export function toWorld(
  piece: { x: number; y: number; heading: number },
  p: Vec,
): Vec {
  const r = rotate(p.x, p.y, piece.heading);
  return { x: piece.x + r.x, y: piece.y + r.y };
}

/**
 * Полилиния проезда через деталь в мировых координатах.
 * Используется для отрисовки, проверки столкновений и анимации поезда.
 */
export function worldPath(
  piece: {
    x: number;
    y: number;
    heading: number;
    kind: PartKind;
    bridgeSpan?: number;
  },
  from: string,
  to: string,
): Vec[] {
  const path = localPaths(piece.kind, piece.bridgeSpan).find(
    (p) => p.from === from && p.to === to,
  );
  if (!path) {
    throw new Error(`Нельзя проехать ${piece.kind}: ${from} → ${to}`);
  }
  return path.points.map((p) => toWorld(piece, p));
}

export function pathLength(points: Vec[]): number {
  let L = 0;
  for (let i = 1; i < points.length; i++) {
    L += distance(points[i - 1], points[i]);
  }
  return L;
}

export function pointAlong(points: Vec[], t: number): { p: Vec; angle: number } {
  const total = pathLength(points);
  let target = Math.max(0, Math.min(1, t)) * total;
  for (let i = 1; i < points.length; i++) {
    const seg = distance(points[i - 1], points[i]);
    if (target <= seg || i === points.length - 1) {
      const k = seg === 0 ? 0 : target / seg;
      return {
        p: {
          x: points[i - 1].x + (points[i].x - points[i - 1].x) * k,
          y: points[i - 1].y + (points[i].y - points[i - 1].y) * k,
        },
        angle: (Math.atan2(
          points[i].y - points[i - 1].y,
          points[i].x - points[i - 1].x,
        ) *
          180) /
          Math.PI,
      };
    }
    target -= seg;
  }
  return { p: points[0], angle: 0 };
}

export function bboxOfPoints(points: Vec[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} | null {
  if (!points.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}
