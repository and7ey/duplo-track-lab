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

export interface Inventory {
  straight: number;
  curve: number;
  switch: number;
  level: number;
}

export interface LayoutModel {
  pieces: PieceModel[];
  joints: Joint[];
  counts: Counts;
  total: number;
  bbox: BBox;
  fingerprint: string;
  name: string;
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
};

export const DEFAULT_INVENTORY: Inventory = {
  straight: 2,
  curve: 12,
  switch: 0,
  level: 0,
};

/** Наборы, с которых удобно начать. */
export interface InventoryPreset {
  id: string;
  title: string;
  hint: string;
  inventory: Inventory;
}

export const PRESETS: InventoryPreset[] = [
  {
    id: '10874',
    title: 'Паровозик 10874',
    hint: '12 кривых · 2 прямые',
    inventory: { straight: 2, curve: 12, switch: 0, level: 0 },
  },
  {
    id: '10875',
    title: 'Грузовой 10875',
    hint: '14 кривых · 2 прямые · 2 стрелки',
    inventory: { straight: 2, curve: 14, switch: 2, level: 1 },
  },
  {
    id: '10882',
    title: 'Набор путей 10882',
    hint: '10 кривых · 1 прямая · 2 стрелки',
    inventory: { straight: 1, curve: 10, switch: 2, level: 1 },
  },
  {
    id: 'big',
    title: 'Паровозик + пути',
    hint: '22 кривых · 3 прямые · 2 стрелки',
    inventory: { straight: 3, curve: 22, switch: 2, level: 1 },
  },
  {
    id: 'grand',
    title: 'Грузовой + пути',
    hint: '24 кривых · 3 прямые · 4 стрелки',
    inventory: { straight: 3, curve: 24, switch: 4, level: 1 },
  },
];
