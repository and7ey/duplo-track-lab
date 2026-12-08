import type { Counts, Inventory, Joint, PieceModel } from './types';

/** Что именно сейчас делает поиск. */
export type SearchPhase =
  | 'seed'
  | 'attach'
  | 'path'
  | 'close'
  | 'candidate'
  | 'check'
  /** Смена крупной стадии без новой геометрии. */
  | 'stage';

export type SearchFamily =
  | 'matching'
  | 'port'
  | 'rewrite'
  | 'theta'
  | 'graph'
  | 'wye'
  | 'random'
  | 'library'
  | 'gallery'
  | 'v2'
  | 'template';

export interface SearchPoint {
  x: number;
  y: number;
}

/**
 * Снимок реального состояния поиска. Содержит уже собранные детали,
 * открытые порты и счётчики; UI рисует именно его, а не декоративную форму.
 */
export interface SearchProgress {
  /** Монотонный номер снимка, ставится воркером/генератором. */
  seq: number;
  /** Номер попытки/кандидата — вместе с seq задаёт ключи React. */
  batch: number;
  /** Внутренняя попытка солвера (у matching — своя нумерация). */
  attempt: number;
  phase: SearchPhase;
  family: SearchFamily;
  pieces: PieceModel[];
  joints: Joint[];
  /** Позиции ещё не закрытых портов. */
  openPorts: SearchPoint[];
  counts: Counts;
  total: number;
  used?: Inventory;
}

export type SearchProgressHandler = (progress: SearchProgress) => void;
