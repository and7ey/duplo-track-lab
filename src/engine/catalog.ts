import { Alg } from './exact';

const A = (n: number, d: number = 1) => Alg.rat(n, d);
const LATERAL = A(256).sub(A(128).mul(Alg.sqrt3));
/** 32√3 — половина хода X-пересечения по диагонали. */
const CROSS_DIAG = Alg.sqrt3.mul(A(32));

export type ConnectorKind =
  | 'track'
  | 'ramp_top'
  | 'arch_foot'
  | 'arch_crest'
  | 'sealed';

export interface PortDef {
  id: string;
  x: Alg;
  y: Alg;
  z: Alg;
  /** 0..23, шаг 15°. */
  h: number;
  kind: ConnectorKind;
}

export interface RouteDef {
  from: string;
  to: string;
}

export interface PieceType {
  id: string;
  name: string;
  category: string;
  width: number;
  /** Полная длина осевой линии, мм (для оценок и отрисовки). */
  length: number;
  ports: PortDef[];
  /** Разрешённые внутренние проезды. */
  routes: RouteDef[];
  /** Высота верхней точки, мм. */
  height?: Alg;
  /** Мост/пандус: деталь участвует в 3D-проверках. */
  elevated?: boolean;
}

export interface PieceCatalog {
  id: string;
  name: string;
  pieces: PieceType[];
}

const route = (from: string, to: string): RouteDef => ({ from, to });
const both = (a: string, b: string): RouteDef[] => [route(a, b), route(b, a)];

const straightRoutes = both('a', 'b');

function port(
  id: string,
  x: Alg,
  y: Alg,
  z: Alg,
  h: number,
  kind: ConnectorKind = 'track',
): PortDef {
  return { id, x, y, z, h, kind };
}

export const STANDARD_CATALOG: PieceCatalog = {
  id: 'duplo-standard',
  name: 'LEGO DUPLO standard track',
  pieces: [
    {
      id: 'straight',
      name: 'Straight 6377',
      category: 'track',
      width: 64,
      length: 128,
      ports: [
        port('a', A(0), A(0), A(0), 12),
        port('b', A(128), A(0), A(0), 0),
      ],
      routes: straightRoutes,
    },
    {
      id: 'curve',
      name: 'Curve 6378',
      category: 'track',
      width: 64,
      length: 134.04,
      ports: [
        port('a', A(0), A(0), A(0), 12),
        port('b', A(128), LATERAL, A(0), 2),
      ],
      routes: straightRoutes,
    },
    {
      id: 'switch',
      name: 'Switch 51943c01',
      category: 'track',
      width: 64,
      length: 268,
      ports: [
        port('stem', A(0), A(0), A(0), 12),
        port('l', A(128), LATERAL, A(0), 2),
        port('r', A(128), LATERAL.neg(), A(0), 22),
      ],
      routes: [
        route('stem', 'l'),
        route('l', 'stem'),
        route('stem', 'r'),
        route('r', 'stem'),
      ],
    },
    {
      id: 'crossing',
      name: 'Crossing 6376',
      category: 'track',
      width: 64,
      length: 256,
      ports: [
        port('a', A(-64), A(0), A(0), 12),
        port('b', A(64), A(0), A(0), 0),
        port('c', A(-32), CROSS_DIAG.neg(), A(0), 16),
        port('d', A(32), CROSS_DIAG, A(0), 4),
      ],
      routes: [...both('a', 'b'), ...both('c', 'd')],
    },
    {
      id: 'level',
      name: 'Level crossing 6391',
      category: 'track',
      width: 160,
      length: 128,
      ports: [
        port('a', A(0), A(0), A(0), 12),
        port('b', A(128), A(0), A(0), 0),
      ],
      routes: straightRoutes,
    },
    {
      id: 'ramp',
      name: 'Bridge ramp 6392',
      category: 'bridge',
      width: 64,
      length: 320,
      height: A(288, 5),
      elevated: true,
      ports: [
        port('low', A(0), A(0), A(0), 12, 'track'),
        port('high', A(320), A(0), A(288, 5), 0, 'ramp_top'),
      ],
      routes: both('low', 'high'),
    },
    {
      id: 'span',
      name: 'Bridge arch 6393',
      category: 'bridge',
      width: 64,
      length: 192,
      height: A(96, 5),
      elevated: true,
      ports: [
        port('foot', A(0), A(0), A(0), 12, 'arch_foot'),
        port('crest', A(192), A(0), A(96, 5), 0, 'arch_crest'),
      ],
      routes: both('foot', 'crest'),
    },
    {
      id: 'buffer',
      name: 'Buffer 35967',
      category: 'track',
      width: 64,
      length: 64,
      ports: [port('a', A(0), A(0), A(0), 12, 'track')],
      routes: [],
    },
    {
      id: 'slope',
      name: 'Slope 35966',
      category: 'track',
      width: 64,
      length: 256,
      height: A(28, 5),
      elevated: true,
      ports: [
        port('a', A(0), A(0), A(0), 12),
        port('b', A(256), A(0), A(28, 5), 0),
      ],
      routes: straightRoutes,
    },
    {
      id: 'bridge',
      name: 'Bridge set 10872 (macro)',
      category: 'bridge',
      width: 64,
      length: 1024,
      height: A(384, 5),
      elevated: true,
      ports: [
        port('a', A(0), A(0), A(0), 12),
        port('b', A(1024), A(0), A(0), 0),
      ],
      routes: straightRoutes,
    },
  ],
};

export function pieceById(
  catalog: PieceCatalog,
  id: string,
): PieceType | undefined {
  return catalog.pieces.find((p) => p.id === id);
}

export function portById(
  piece: PieceType,
  id: string,
): PortDef | undefined {
  return piece.ports.find((p) => p.id === id);
}

/** Совместимость типов соединителей. */
export function connectorsMate(a: ConnectorKind, b: ConnectorKind): boolean {
  if (a === 'sealed' || b === 'sealed') return false;
  if (a === 'track' && b === 'track') return true;
  if (a === 'ramp_top' && b === 'arch_foot') return true;
  if (a === 'arch_foot' && b === 'ramp_top') return true;
  if (a === 'arch_crest' && b === 'arch_crest') return true;
  if (a === 'arch_crest' && b === 'ramp_top') return true;
  if (a === 'ramp_top' && b === 'arch_crest') return true;
  return false;
}

/** Ошибки каталога: дубли id, битые маршруты, некорректные числа. */
export function validateCatalog(catalog: PieceCatalog): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const piece of catalog.pieces) {
    if (ids.has(piece.id)) errors.push(`Дубль детали ${piece.id}`);
    ids.add(piece.id);
    const ports = new Set<string>();
    for (const p of piece.ports) {
      if (ports.has(p.id)) {
        errors.push(`${piece.id}: дубль порта ${p.id}`);
      }
      ports.add(p.id);
      if (!Number.isFinite(p.x.toNumber()) || !Number.isFinite(p.y.toNumber())) {
        errors.push(`${piece.id}.${p.id}: нечисловая координата`);
      }
    }
    for (const r of piece.routes) {
      if (!ports.has(r.from) || !ports.has(r.to)) {
        errors.push(`${piece.id}: маршрут ${r.from}→${r.to} ссылается на неизвестный порт`);
      }
    }
  }
  return errors;
}

export { LATERAL, A as alg };
