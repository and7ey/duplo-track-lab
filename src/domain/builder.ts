import {
  MM,
  PARTS,
  placementFromPort,
  portsMatch,
  worldPort,
  angleDiff,
  distance,
  type PartKind,
  type Pose,
} from './geometry';
import type { Joint, PieceModel, PortRef } from './types';

export interface SeqItem {
  kind: Extract<PartKind, 'straight' | 'curve' | 'level' | 'bridge'>;
  /** Для кривой: +1 — поворот влево, −1 — вправо. */
  turn?: 1 | -1;
}

export interface LensSpec {
  /** Индекс первого заменяемого прямого участка. */
  index: number;
  /** Сколько прямых заменяет разъезд (минимум 4). */
  count: number;
}

export interface BuildResult {
  pieces: PieceModel[];
  joints: Joint[];
  startPort: PortRef;
  items: SeqItem[];
  lenses: LensSpec[];
}

const CURVES_PER_TEARDROP_LANE = 10;

/**
 * Позволяет подмешивать переезды (6391) вместо обычных прямых:
 * по геометрии это одно и то же.
 */
export type StraightFeeder = () => 'straight' | 'level';

export class LayoutBuilder {
  pieces: PieceModel[] = [];
  joints: Joint[] = [];
  private jointSeq = 0;

  constructor(private readonly straightFeeder?: StraightFeeder) {}

  portPose(ref: PortRef): Pose {
    const piece = this.pieces[ref.piece];
    if (!piece) throw new Error(`Нет детали ${ref.piece}`);
    const pose = piece.ports[ref.port];
    if (!pose) throw new Error(`У детали ${ref.piece} нет порта ${ref.port}`);
    return pose;
  }

  /** Ставит деталь, пристёгивая её порт entry к открытому порту attach. */
  add(kind: PartKind, attach: PortRef | null, entry: string): PieceModel {
    let x = 0;
    let y = 0;
    let heading = 0;
    if (attach) {
      const cursor = this.portPose(attach);
      const placed = placementFromPort(kind, entry, cursor);
      x = placed.x;
      y = placed.y;
      heading = placed.heading;
    }

    const piece: PieceModel = {
      id: this.pieces.length,
      kind,
      x,
      y,
      heading,
      ports: {},
      switchState: 0,
    };
    for (const p of PARTS[kind].ports) {
      piece.ports[p.id] = worldPort(
        kind,
        { x, y, heading },
        p.id,
      );
    }
    this.pieces.push(piece);

    if (attach) {
      this.connect(attach, { piece: piece.id, port: entry });
    }
    return piece;
  }

  /** Соединяет два открытых порта; проверяет, что они действительно стыкуются. */
  connect(a: PortRef, b: PortRef, strict = true): void {
    const pa = this.portPose(a);
    const pb = this.portPose(b);
    if (a.piece === b.piece) {
      throw new Error('Нельзя соединить деталь саму с собой');
    }
    if (!portsMatch(pa, pb)) {
      const msg =
        `Порты не стыкуются: ${a.piece}.${a.port} и ${b.piece}.${b.port}. ` +
        `Расстояние ${distance(pa, pb).toFixed(2)} мм, ` +
        `разница углов ${angleDiff(pa.h, pb.h).toFixed(1)}°.`;
      if (strict) throw new Error(msg);
      console.warn(msg);
    }
    this.joints.push({
      id: this.jointSeq++,
      a,
      b,
      x: (pa.x + pb.x) / 2,
      y: (pa.y + pb.y) / 2,
    });
  }

  private ref(piece: PieceModel, port: string): PortRef {
    return { piece: piece.id, port };
  }

  private addCurve(cursor: PortRef, turn: 1 | -1): PortRef {
    // Кривая, проезжаемая a→b, поворачивает влево (+30°).
    // Чтобы повернуть вправо, заезжаем в неё с порта b.
    const entry = turn > 0 ? 'a' : 'b';
    const piece = this.add('curve', cursor, entry);
    return this.ref(piece, turn > 0 ? 'b' : 'a');
  }

  private addStraight(
    cursor: PortRef,
    kind?: 'straight' | 'level',
  ): PortRef {
    const actual = kind ?? this.straightFeeder?.() ?? 'straight';
    const piece = this.add(actual, cursor, 'a');
    return this.ref(piece, 'b');
  }

  /**
   * Разъезд: две стрелки и две параллельные ветки.
   * Заменяет count прямых (count ≥ 4), расходуя 2 стрелки, 4 кривые
   * и 2·(count−4) прямых. Геометрия проверена: концы веток совпадают.
   */
  private buildLens(cursor: PortRef, count: number): PortRef {
    if (count < 4) throw new Error('Для разъезда нужно минимум 4 прямые');
    const a = this.add('switch', cursor, 'stem');
    const aL = this.ref(a, 'l');
    const aR = this.ref(a, 'r');

    let lane1 = this.addCurve(aL, -1);
    for (let i = 0; i < count - 4; i++) {
      lane1 = this.addStraight(lane1);
    }
    lane1 = this.addCurve(lane1, -1);

    const b = this.add('switch', lane1, 'r');

    let lane2 = this.addCurve(aR, +1);
    for (let i = 0; i < count - 4; i++) {
      lane2 = this.addStraight(lane2);
    }
    lane2 = this.addCurve(lane2, +1);
    this.connect(lane2, this.ref(b, 'l'));

    return this.ref(b, 'stem');
  }

  /**
   * Собирает замкнутый трек по последовательности деталей.
   * Последовательность должна начинаться с прямой или левой кривой:
   * так первая деталь ставится в начало координат без разворотов.
   */
  buildLoop(items: SeqItem[], lenses: LensSpec[]): BuildResult {
    if (!items.length) throw new Error('Пустой план');
    const first = items[0];
    if (first.kind === 'curve' && first.turn !== 1) {
      throw new Error('План должен начинаться с прямой или левой кривой');
    }

    const sorted = [...lenses].sort((x, y) => x.index - y.index);
    let lensCursor = 0;
    for (const lens of sorted) {
      if (lens.index <= 0) throw new Error('Разъезд не может начинаться с нуля');
      if (lens.index < lensCursor) {
        throw new Error('Разъезды пересекаются');
      }
      if (lens.count < 4) throw new Error('Разъезд слишком короткий');
      for (let i = lens.index; i < lens.index + lens.count; i++) {
        if (!items[i] || (items[i].kind !== 'straight' && items[i].kind !== 'level')) {
          throw new Error('Разъезд можно ставить только на прямые');
        }
      }
      lensCursor = lens.index + lens.count;
    }

    const firstPiece = this.add(
      first.kind,
      null,
      'a',
    );
    const startPort = this.ref(firstPiece, 'a');
    let cursor = this.ref(firstPiece, 'b');

    let i = 1;
    while (i < items.length) {
      const lens = sorted.find((l) => l.index === i);
      if (lens) {
        cursor = this.buildLens(cursor, lens.count);
        i += lens.count;
        continue;
      }
      const item = items[i];
      if (item.kind === 'curve') {
        cursor = this.addCurve(cursor, item.turn ?? 1);
      } else if (item.kind === 'level') {
        cursor = this.addStraight(cursor, 'level');
      } else if (item.kind === 'bridge') {
        const bridge = this.add('bridge', cursor, 'a');
        cursor = this.ref(bridge, 'b');
      } else {
        cursor = this.addStraight(cursor);
      }
      i++;
    }

    this.connect(cursor, startPort);
    return {
      pieces: this.pieces,
      joints: this.joints,
      startPort,
      items,
      lenses: sorted,
    };
  }

  /**
   * Двойная петля: две стрелки стыкуются стеблями, а плечи соединены
   * двумя дугами по 10 кривых. 2 стрелки + 20 кривых, без прямых.
   */
  buildTeardrop(): BuildResult {
    const a = this.add('switch', null, 'stem');
    const b = this.add('switch', this.ref(a, 'stem'), 'stem');

    let lane1 = this.ref(a, 'l');
    for (let i = 0; i < CURVES_PER_TEARDROP_LANE; i++) {
      lane1 = this.addCurve(lane1, +1);
    }
    this.connect(lane1, this.ref(b, 'r'));

    let lane2 = this.ref(a, 'r');
    for (let i = 0; i < CURVES_PER_TEARDROP_LANE; i++) {
      lane2 = this.addCurve(lane2, -1);
    }
    this.connect(lane2, this.ref(b, 'l'));

    return {
      pieces: this.pieces,
      joints: this.joints,
      startPort: this.ref(a, 'stem'),
      items: [],
      lenses: [],
    };
  }
}

/** Сколько каких деталей в готовой модели. */
export function countPieces(pieces: PieceModel[]): {
  straight: number;
  curve: number;
  switch: number;
  level: number;
  bridge: number;
} {
  const counts = { straight: 0, curve: 0, switch: 0, level: 0, bridge: 0 };
  for (const p of pieces) counts[p.kind] += 1;
  return counts;
}

export function totalLengthMm(pieces: PieceModel[]): number {
  let total = 0;
  for (const p of pieces) {
    if (p.kind === 'curve') total += 134.04;
    else if (p.kind === 'bridge') total += MM.bridgeLength;
    else total += MM.straight;
  }
  return total;
}
