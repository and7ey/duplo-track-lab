import type { PartKind, Pose } from './geometry';

export interface PieceModel {
  id: number;
  kind: PartKind;
  x: number;
  y: number;
  heading: number;
  /** Мировые позы портов: ключ — id порта. */
  ports: Record<string, Pose>;
  /** Положение рычага стрелки: 0 — левое плечо, 1 — правое. */
  switchState: 0 | 1;
  /** Сколько прямых 128 мм вставлено между половинами моста. */
  bridgeSpan?: number;
}

export interface PortRef {
  piece: number;
  port: string;
}

export interface Joint {
  id: number;
  a: PortRef;
  b: PortRef;
  x: number;
  y: number;
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type Counts = Record<PartKind, number>;

export type LayoutNameKey =
  | 'doubleLoop'
  | 'theta'
  | 'switchWeb'
  | 'passingLoop'
  | 'doublePassingLoop'
  | 'circle'
  | 'stadium'
  | 'longLoop'
  | 'field'
  | 'oval'
  | 'bridge'
  | 'bridgeLoop'
  | 'bridgePassingLoop'
  | 'overpass'
  | 'splitOverpass'
  | 'figureEight'
  | 'dodecagon'
  | 'hexLoop'
  | 'squareLoop'
  | 'triangleLoop'
  | 'crossingLoop'
  | 'clover'
  | 'doubleCrossover'
  | 'chord';

export interface Inventory {
  straight: number;
  curve: number;
  switch: number;
  level: number;
  /** Пересечения 6376: две прямые, пересекающиеся по центру под 60°. */
  crossing: number;
  /** Комплекты моста: 2 пандуса 6392 + 2 арки 6393 (4 детали). */
  bridge: number;
}

export interface LayoutModel {
  pieces: PieceModel[];
  joints: Joint[];
  counts: Counts;
  total: number;
  bbox: BBox;
  fingerprint: string;
  name: string;
  /** Ключ локализованного названия (для смены языка). */
  nameKey?: LayoutNameKey;
  /** Сколько путепроводов (мост над другим путём) в треке. */
  overpasses?: number;
  /** Натяг на стыках для классических форм (например, восьмёрки), мм. */
  flexMm?: number;
  /** Сколько прямых вставлено между половинами раздвинутого моста. */
  bridgeSpan?: number;
  /** Форма собрана солвером сетей. */
  source?: 'solver';
  /** Каким солвером: порт-граф или rewrite. */
  solverKind?: 'port' | 'rewrite' | 'theta' | 'graph' | 'wye' | 'random' | 'library' | 'gallery' | 'v2' | 'chord';
  /** Сеть собрана общим open-port matching. */
  matching?: boolean;
  /** Сколько кругов нужно, чтобы поезд проехал все детали. */
  lapsToCover: number;
  /** С какого порта начинается маршрут (у двойной петли — со стебля). */
  startEntry: 'a' | 'stem';
}

export interface LayoutRecord {
  id: string;
  createdAt: number;
  inventory: Inventory;
  fraction: number;
  /** Полный план в виде геометрии; хранится в localStorage. */
  layout: LayoutModel;
}

export const EMPTY_COUNTS: Counts = {
  straight: 0,
  curve: 0,
  switch: 0,
  level: 0,
  crossing: 0,
  bridge: 0,
};

export const DEFAULT_INVENTORY: Inventory = {
  straight: 2,
  curve: 12,
  switch: 0,
  level: 0,
  crossing: 0,
  bridge: 0,
};

/** Наборы, с которых удобно начать. */
export interface InventoryPreset {
  id: string;
  inventory: Inventory;
}

export const PRESETS: InventoryPreset[] = [
  {
    id: '10874',
    inventory: {
      straight: 2,
      curve: 12,
      switch: 0,
      level: 0,
      crossing: 0,
      bridge: 0,
    },
  },
  {
    id: '10875',
    inventory: {
      straight: 2,
      curve: 14,
      switch: 2,
      level: 1,
      crossing: 1,
      bridge: 0,
    },
  },
  {
    id: '10882',
    inventory: {
      straight: 1,
      curve: 10,
      switch: 2,
      level: 1,
      crossing: 1,
      bridge: 0,
    },
  },
  {
    id: 'big',
    inventory: {
      straight: 3,
      curve: 22,
      switch: 2,
      level: 1,
      crossing: 1,
      bridge: 0,
    },
  },
  {
    id: 'grand',
    inventory: {
      straight: 3,
      curve: 24,
      switch: 4,
      level: 1,
      crossing: 2,
      bridge: 0,
    },
  },
  {
    id: 'bridge-steam',
    inventory: {
      straight: 10,
      curve: 12,
      switch: 0,
      level: 0,
      crossing: 0,
      bridge: 1,
    },
  },
  {
    id: 'bridge-all',
    inventory: {
      straight: 11,
      curve: 22,
      switch: 2,
      level: 1,
      crossing: 1,
      bridge: 1,
    },
  },
  {
    id: 'overpass',
    inventory: {
      straight: 8,
      curve: 18,
      switch: 0,
      level: 0,
      crossing: 0,
      bridge: 1,
    },
  },
];
