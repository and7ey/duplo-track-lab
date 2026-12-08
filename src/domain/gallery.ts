import data from '../data/gallery-50.json';
import { PARTS, worldPort, type PartKind } from './geometry';
import type { Counts, Inventory, Joint, PieceModel } from './types';

const KINDS: PartKind[] = [
  'straight',
  'curve',
  'switch',
  'level',
  'crossing',
  'bridge',
];

interface RawLayout {
  pieces: number[][];
  joints: (string | number)[][];
  counts: Counts;
  total: number;
  fingerprint: string;
  wyes: number;
  balloons: number;
}

export interface GalleryLayout {
  pieces: PieceModel[];
  joints: Joint[];
  counts: Counts;
  total: number;
  fingerprint: string;
  wyes: number;
  balloons: number;
}

export const GALLERY_INVENTORY = data.inventory as Inventory;
export const GALLERY_COUNT = data.layouts.length;

export function allGalleryLayouts(): GalleryLayout[] {
  return (data.layouts as RawLayout[]).map(hydrate);
}

function hydrate(raw: RawLayout): GalleryLayout {
  const pieces: PieceModel[] = raw.pieces.map((row, id) => {
    const kind = KINDS[row[0]];
    const piece: PieceModel = {
      id,
      kind,
      x: row[1],
      y: row[2],
      heading: row[3],
      ports: {},
      switchState: (row[4] ?? 0) as 0 | 1,
      ...(row[5] ? { bridgeSpan: row[5] } : {}),
    };
    for (const port of PARTS[kind].ports) {
      piece.ports[port.id] = worldPort(kind, piece, port.id);
    }
    return piece;
  });
  const joints: Joint[] = raw.joints.map((row, id) => {
    const a = { piece: Number(row[0]), port: String(row[1]) };
    const b = { piece: Number(row[2]), port: String(row[3]) };
    const pa = pieces[a.piece].ports[a.port];
    const pb = pieces[b.piece].ports[b.port];
    return { id, a, b, x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
  });
  return {
    pieces,
    joints,
    counts: raw.counts,
    total: raw.total,
    fingerprint: raw.fingerprint,
    wyes: raw.wyes,
    balloons: raw.balloons,
  };
}

function fits(counts: Counts, inv: Inventory): boolean {
  return (
    counts.straight <= inv.straight &&
    counts.curve <= inv.curve &&
    counts.switch <= inv.switch &&
    counts.level <= inv.level &&
    counts.crossing <= inv.crossing &&
    counts.bridge <= inv.bridge
  );
}

/**
 * Готовая сеть из офлайн-галереи для инвентаря 50/50/50/50/2.
 * Браузер не запускает поиск: выбирает запись и восстанавливает позы портов.
 */
export function pickGalleryLayout(
  inv: Inventory,
  seed: number,
  previousSwitchCount?: number,
): GalleryLayout | null {
  const candidates = (data.layouts as RawLayout[]).filter((layout) =>
    fits(layout.counts, inv),
  );
  if (!candidates.length) return null;
  const groups = new Map<number, RawLayout[]>();
  for (const layout of candidates) {
    const list = groups.get(layout.counts.switch) ?? [];
    list.push(layout);
    groups.set(layout.counts.switch, list);
  }
  const keys = [...groups.keys()].sort((a, b) => a - b);
  let index = Math.abs(seed) % keys.length;
  if (previousSwitchCount !== undefined && keys.length > 1) {
    const at = keys.indexOf(previousSwitchCount);
    if (at >= 0) index = (at + 1) % keys.length;
  }
  const group = groups.get(keys[index])!;
  return hydrate(group[Math.abs(seed) % group.length]);
}
