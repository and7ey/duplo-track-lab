import type { ConnectorKind, PieceType } from './catalog';
import { connectorsMate, portById } from './catalog';
import { Alg } from './exact';
import {
  localToWorld,
  matingPose,
  pose,
  rotateVector,
  type ExactPose,
} from './pose';

export interface PlacedPiece {
  id: number;
  type: PieceType;
  pose: ExactPose;
  ports: Record<string, ExactPose>;
}

export interface ExactJoint {
  a: { piece: number; port: string };
  b: { piece: number; port: string };
}

/**
 * Точная раскладка: деталь ставится к открытому порту, все позы портов
 * вычисляются в ℚ(√2,√3). Соединение проверяется равенством, а не допуском.
 */
export class ExactLayout {
  pieces: PlacedPiece[] = [];
  joints: ExactJoint[] = [];
  forcedMm: number[] = [];

  place(
    type: PieceType,
    x: Alg,
    y: Alg,
    z: Alg,
    h: number,
  ): PlacedPiece {
    const id = this.pieces.length;
    const base = pose(x, y, z, h);
    const ports: Record<string, ExactPose> = {};
    for (const p of type.ports) {
      ports[p.id] = localToWorld(base, p);
    }
    const placed: PlacedPiece = { id, type, pose: base, ports };
    this.pieces.push(placed);
    return placed;
  }

  /** Ставит деталь так, чтобы её порт entry примкнул к cursor. */
  attach(
    type: PieceType,
    entryId: string,
    cursor: ExactPose,
    cursorKind: ConnectorKind,
    attachTo?: { piece: number; port: string },
  ): PlacedPiece {
    const entry = portById(type, entryId);
    if (!entry) throw new Error(`${type.id}: нет порта ${entryId}`);
    if (!connectorsMate(entry.kind, cursorKind)) {
      throw new Error(
        `${type.id}.${entryId} (${entry.kind}) не стыкуется с ${cursorKind}`,
      );
    }
    const h = cursor.h + 12 - entry.h;
    const r = rotateVector(entry.x, entry.y, h);
    const x = cursor.x.sub(r.x);
    const y = cursor.y.sub(r.y);
    const z = cursor.z.sub(entry.z);
    const placed = this.place(type, x, y, z, h);
    const actual = placed.ports[entryId];
    if (!matingPose(actual, cursor)) {
      throw new Error(`${type.id}.${entryId}: стык не совпал`);
    }
    if (attachTo) {
      this.connect(attachTo, { piece: placed.id, port: entryId });
    }
    return placed;
  }

  connect(
    a: { piece: number; port: string },
    b: { piece: number; port: string },
  ): void {
    const pa = this.pieces[a.piece]?.ports[a.port];
    const pb = this.pieces[b.piece]?.ports[b.port];
    if (!pa || !pb) throw new Error('Неизвестный порт при соединении');
    if (!matingPose(pa, pb)) {
      const dx = pa.x.sub(pb.x).toNumber();
      const dy = pa.y.sub(pb.y).toNumber();
      const dz = pa.z.sub(pb.z).toNumber();
      throw new Error(
        `Стык не совпал: зазор ${Math.hypot(dx, dy, dz).toFixed(6)} мм, ` +
          `углы ${pa.h * 15}°/${pb.h * 15}°`,
      );
    }
    const kindA = portById(this.pieces[a.piece].type, a.port)!.kind;
    const kindB = portById(this.pieces[b.piece].type, b.port)!.kind;
    if (!connectorsMate(kindA, kindB)) {
      throw new Error(`Несовместимые соединители ${kindA}/${kindB}`);
    }
    this.joints.push({ a, b });
  }

  /** Соединение с натягом: только для классических форм с люфтом. */
  connectForced(
    a: { piece: number; port: string },
    b: { piece: number; port: string },
    slop: number,
  ): number | null {
    const pa = this.port(a.piece, a.port);
    const pb = this.port(b.piece, b.port);
    const kindA = portById(this.pieces[a.piece].type, a.port)!.kind;
    const kindB = portById(this.pieces[b.piece].type, b.port)!.kind;
    if (!connectorsMate(kindA, kindB)) return null;
    let gap = Math.hypot(
      pa.x.sub(pb.x).toNumber(),
      pa.y.sub(pb.y).toNumber(),
      pa.z.sub(pb.z).toNumber(),
    );
    if (gap > slop) return null;
    if ((pa.h + 12) % 24 !== pb.h) return null;
    this.joints.push({ a, b });
    this.forcedMm.push(gap);
    return gap;
  }

  port(piece: number, port: string): ExactPose {
    const p = this.pieces[piece]?.ports[port];
    if (!p) throw new Error(`Нет порта ${piece}.${port}`);
    return p;
  }

  openPorts(): { piece: number; port: string }[] {
    const used = new Set<string>();
    for (const j of this.joints) {
      used.add(`${j.a.piece}.${j.a.port}`);
      used.add(`${j.b.piece}.${j.b.port}`);
    }
    const out: { piece: number; port: string }[] = [];
    for (const piece of this.pieces) {
      for (const p of piece.type.ports) {
        const key = `${piece.id}.${p.id}`;
        if (!used.has(key)) out.push({ piece: piece.id, port: p.id });
      }
    }
    return out;
  }

  /** Замкнутость всех обычных портов (sealed не требуется). */
  isFullyConnected(): boolean {
    return this.pieces.every((piece) =>
      piece.type.ports.every(
        (p) =>
          p.kind === 'sealed' ||
          this.joints.some(
            (j) =>
              (j.a.piece === piece.id && j.a.port === p.id) ||
              (j.b.piece === piece.id && j.b.port === p.id),
          ),
      ),
    );
  }
}
