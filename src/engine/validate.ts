import { connectorsMate, portById } from './catalog';
import type { ExactLayout } from './layout';
import { matingPose } from './pose';

export interface ExactValidation {
  ok: boolean;
  errors: string[];
  openPorts: { piece: number; port: string }[];
  joints: number;
  /** Сколько стыков принято с измеренным зазором (только при maxGap). */
  forcedJoints?: number;
}

export interface ExactValidationOptions {
  /** Разрешить стыки с зазором не больше maxGap мм (измеренный люфт). */
  maxGap?: number;
}

/**
 * Независимая проверка точной раскладки: каждый стык совпадает по x/y/z
 * и противоположен по направлению, типы соединителей совместимы, все
 * неслужебные порты использованы ровно один раз.
 */
export function validateExactLayout(
  layout: ExactLayout,
  options: ExactValidationOptions = {},
): ExactValidation {
  const errors: string[] = [];
  let forcedJoints = 0;
  const used = new Map<string, number>();
  for (const joint of layout.joints) {
    const pa = layout.port(joint.a.piece, joint.a.port);
    const pb = layout.port(joint.b.piece, joint.b.port);
    if (!matingPose(pa, pb)) {
      const gap = Math.hypot(
        pa.x.sub(pb.x).toNumber(),
        pa.y.sub(pb.y).toNumber(),
        pa.z.sub(pb.z).toNumber(),
      );
      const headingOk = (pa.h + 12) % 24 === pb.h;
      if (
        options.maxGap !== undefined &&
        gap <= options.maxGap &&
        headingOk
      ) {
        forcedJoints++;
      } else {
        errors.push(
          `Стык ${joint.a.piece}.${joint.a.port}–${joint.b.piece}.${joint.b.port} не совпал`,
        );
      }
    }
    const ka = portById(
      layout.pieces[joint.a.piece].type,
      joint.a.port,
    )!.kind;
    const kb = portById(
      layout.pieces[joint.b.piece].type,
      joint.b.port,
    )!.kind;
    if (!connectorsMate(ka, kb)) {
      errors.push(`Несовместимые соединители ${ka}/${kb}`);
    }
    for (const ref of [joint.a, joint.b]) {
      const key = `${ref.piece}.${ref.port}`;
      used.set(key, (used.get(key) ?? 0) + 1);
    }
  }
  const openPorts: { piece: number; port: string }[] = [];
  for (const piece of layout.pieces) {
    for (const port of piece.type.ports) {
      if (port.kind === 'sealed') continue;
      const key = `${piece.id}.${port.id}`;
      const count = used.get(key) ?? 0;
      if (count === 0) openPorts.push({ piece: piece.id, port: port.id });
      if (count > 1) errors.push(`Порт ${key} использован ${count} раза`);
    }
  }
  if (openPorts.length) {
    errors.push(`Открытых портов: ${openPorts.length}`);
  }
  return {
    ok: errors.length === 0,
    errors,
    openPorts,
    joints: layout.joints.length,
    ...(options.maxGap !== undefined ? { forcedJoints } : {}),
  };
}
