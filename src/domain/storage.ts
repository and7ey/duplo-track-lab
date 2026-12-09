import type { Inventory, LayoutRecord } from './types';
import { layoutFingerprint } from './verify';
import {
  detectLang,
  isLang,
  t,
  type Lang,
} from '../i18n';

const STORAGE_KEY = 'duplo-track-lab:v1';
const ROUTE_DEFAULT_KEY = 'duplo-track-lab:route-off-default';
const MAX_HISTORY = 48;

export interface AppState {
  version: 1;
  lang: Lang;
  inventory: Inventory;
  fraction: number;
  history: LayoutRecord[];
  currentId: string | null;
  numbers: boolean;
  route: boolean;
}

export function defaultState(
  inventory: Inventory,
  fraction: number,
  lang: Lang = detectLang(),
): AppState {
  return {
    version: 1,
    lang,
    inventory,
    fraction,
    history: [],
    currentId: null,
    numbers: true,
    route: false,
  };
}

function isInt(n: unknown, min = 0, max = 999): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max && Number.isInteger(n);
}

function sanitizeInventory(raw: unknown): Inventory | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (
    !isInt(r.straight) ||
    !isInt(r.curve) ||
    !isInt(r.switch) ||
    !isInt(r.level)
  ) {
    return null;
  }
  return {
    straight: r.straight,
    curve: r.curve,
    switch: r.switch,
    level: r.level,
    crossing: isInt(r.crossing) ? r.crossing : 0,
    bridge: isInt(r.bridge) ? r.bridge : 0,
  };
}

function sanitizeRecord(raw: unknown): LayoutRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !isInt(r.createdAt, 0, 1e15)) return null;
  const inventory = sanitizeInventory(r.inventory);
  if (!inventory) return null;
  const layout = r.layout as Record<string, unknown> | undefined;
  if (
    !layout ||
    !Array.isArray(layout.pieces) ||
    !Array.isArray(layout.joints) ||
    typeof layout.fingerprint !== 'string' ||
    !layout.pieces.length
  ) {
    return null;
  }
  return raw as unknown as LayoutRecord;
}

export function loadState(fallbackInventory: Inventory): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState(fallbackInventory, 1);
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const inventory = sanitizeInventory(parsed.inventory) ?? fallbackInventory;
    const fraction =
      typeof parsed.fraction === 'number' && parsed.fraction >= 0.2 && parsed.fraction <= 1
        ? parsed.fraction
        : 1;
    const historyRaw = Array.isArray(parsed.history) ? parsed.history : [];
    const history = historyRaw
      .map(sanitizeRecord)
      .filter((r): r is LayoutRecord => r !== null)
      .slice(0, MAX_HISTORY);
    const currentId =
      typeof parsed.currentId === 'string' &&
      history.some((h) => h.id === parsed.currentId)
        ? parsed.currentId
        : history[0]?.id ?? null;
    // Один раз переводим сохранённый route на новый дефолт «выключено».
    const routeMigrated =
      localStorage.getItem(ROUTE_DEFAULT_KEY) === '1';
    if (!routeMigrated) localStorage.setItem(ROUTE_DEFAULT_KEY, '1');
    return {
      version: 1,
      lang: isLang(parsed.lang) ? parsed.lang : detectLang(),
      inventory,
      fraction,
      history,
      currentId,
      numbers: parsed.numbers !== false,
      route: routeMigrated ? parsed.route === true : false,
    };
  } catch {
    return defaultState(fallbackInventory, 1);
  }
}

export function saveState(state: AppState): void {
  try {
    const trimmed: AppState = {
      ...state,
      history: state.history.slice(0, MAX_HISTORY),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Переполнение хранилища или приватный режим — приложение продолжает работать.
  }
}

export function newRecord(
  inventory: Inventory,
  fraction: number,
  layout: LayoutRecord['layout'],
): LayoutRecord {
  return {
    id:
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `track-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
    inventory: { ...inventory },
    fraction,
    layout,
  };
}

/** Отпечатки треков за последние дни — чтобы не повторяться. */
export function recentFingerprints(
  history: LayoutRecord[],
  days = 12,
): Set<string> {
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  const set = new Set<string>();
  for (const record of history) {
    if (record.createdAt >= since) {
      set.add(layoutFingerprint(record.layout.pieces));
    }
  }
  return set;
}

/** Все формы истории — для определения повторов. */
export function historyFingerprints(history: LayoutRecord[]): Set<string> {
  return new Set(history.map((r) => layoutFingerprint(r.layout.pieces)));
}

/** Был ли уже простой овал 12 кривых + 2 прямые/переезда. */
export function hasSimpleOval(history: LayoutRecord[]): boolean {
  return history.some((r) => {
    const c = r.layout.counts;
    return (
      c.switch === 0 &&
      (c.crossing ?? 0) === 0 &&
      (c.bridge ?? 0) === 0 &&
      c.curve === 12 &&
      c.straight + c.level === 2
    );
  });
}

export function formatDate(ts: number, lang: Lang = 'ru'): string {
  const d = new Date(ts);
  const today = new Date();
  const sameDay =
    d.getDate() === today.getDate() &&
    d.getMonth() === today.getMonth() &&
    d.getFullYear() === today.getFullYear();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const isYesterday =
    d.getDate() === yesterday.getDate() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getFullYear() === yesterday.getFullYear();
  const time = d.toLocaleTimeString(lang === 'ru' ? 'ru-RU' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (sameDay) return t(lang, 'date.today', { time });
  if (isYesterday) return t(lang, 'date.yesterday', { time });
  return d.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB', {
    day: 'numeric',
    month: 'short',
  });
}
