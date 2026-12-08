import { countPieces } from '../domain/builder';
import type { Counts, Joint, PieceModel } from '../domain/types';
import {
  checkLayout,
  hasCollisions,
  layoutFingerprint,
  type LayoutCheck,
} from '../domain/verify';
import { pieceById, portById, STANDARD_CATALOG } from './catalog';
import { Alg } from './exact';
import { ExactLayout } from './layout';
import {
  reverseClosureFeasible,
  type ReverseAction,
  type ReverseInventory,
  type ReverseOptions,
  type ReversePort,
} from './reverseJunctions';
import { validateExactLayout } from './validate';
import { convert, placeWye } from './wye';

const CROSSING = pieceById(STANDARD_CATALOG, 'crossing')!;
const CURVE = pieceById(STANDARD_CATALOG, 'curve')!;
const STRAIGHT = pieceById(STANDARD_CATALOG, 'straight')!;

type PortRef = { piece: number; port: string };

function runPath(
  layout: ExactLayout,
  from: PortRef,
  seq: ('S' | 'L' | 'R')[],
): PortRef {
  let cur = from;
  for (const ch of seq) {
    const type = ch === 'S' ? STRAIGHT : CURVE;
    const pose = layout.port(cur.piece, cur.port);
    const kind = portById(layout.pieces[cur.piece].type, cur.port)!.kind;
    const entry = ch === 'R' ? 'b' : 'a';
    const next = layout.attach(type, entry, pose, kind, cur);
    cur = { piece: next.id, port: ch === 'R' ? 'a' : 'b' };
  }
  return cur;
}

/**
 * Достраивает точную сеть по плану обратного решателя.
 * Начальные порты уже должны существовать в layout.
 */
export function buildReversePlan(
  layout: ExactLayout,
  initialPorts: { id: number; ref: PortRef }[],
  plan: ReverseAction[],
): { ok: boolean; error?: string } {
  const ports = new Map<number, PortRef>();
  for (const p of initialPorts) ports.set(p.id, p.ref);
  const ref = (id: number): PortRef => {
    const p = ports.get(id);
    if (!p) throw new Error(`Нет порта ${id} для плана`);
    return p;
  };
  try {
    for (const action of plan) {
      if (action.kind === 'join') {
        layout.connect(ref(action.a), ref(action.b));
        ports.delete(action.a);
        ports.delete(action.b);
      } else if (action.kind === 'balloon') {
        let cur = ref(action.a);
        for (let i = 0; i < 10; i++) {
          const pose = layout.port(cur.piece, cur.port);
          const kind = portById(layout.pieces[cur.piece].type, cur.port)!.kind;
          const next = layout.attach(CURVE, 'b', pose, kind, cur);
          cur = { piece: next.id, port: 'a' };
        }
        layout.connect(cur, ref(action.b));
        ports.delete(action.a);
        ports.delete(action.b);
      } else if (action.kind === 'path') {
        const end = runPath(layout, ref(action.a), action.seq);
        layout.connect(end, ref(action.b));
        ports.delete(action.a);
        ports.delete(action.b);
      } else if (action.kind === 'grow') {
        let cur = ref(action.a);
        for (let i = 0; i < action.k; i++) {
          const pose = layout.port(cur.piece, cur.port);
          const kind = portById(layout.pieces[cur.piece].type, cur.port)!.kind;
          const next = layout.attach(STRAIGHT, 'a', pose, kind, cur);
          cur = { piece: next.id, port: 'b' };
        }
        const wye = placeWye(layout, cur);
        if (!wye) throw new Error('Не удалось поставить развязку');
        ports.delete(action.a);
        ports.set(action.childB, wye.stems.b);
        ports.set(action.childC, wye.stems.c);
      } else if (action.kind === 'cross') {
        const from = ref(action.a);
        const pose = layout.port(from.piece, from.port);
        const kind = portById(
          layout.pieces[from.piece].type,
          from.port,
        )!.kind;
        const placed = layout.attach(CROSSING, action.entry, pose, kind, from);
        ports.delete(action.a);
        const open = CROSSING.ports.filter(
          (p) => p.id !== action.entry && p.kind !== 'sealed',
        );
        open.forEach((p, index) => {
          ports.set(action.children[index], { piece: placed.id, port: p.id });
        });
      }
    }
    if (ports.size) {
      return { ok: false, error: `Остались открытые порты: ${ports.size}` };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export interface ReverseSynthesis {
  layout: ExactLayout;
  plan: ReverseAction[];
  pieces: PieceModel[];
  joints: Joint[];
  counts: Counts;
  total: number;
  fingerprint: string;
  check: LayoutCheck;
  nodes: number;
}

export interface ReverseSynthesisOptions extends ReverseOptions {
  /** Стартовая развязка или пересечение. */
  root?: 'wye' | 'crossing';
}

/**
 * Обратный синтез: ставит корневую развязку/пересечение, затем строит
 * замкнутую сеть по плану reverseClosureFeasible.
 */
export function synthesizeReverse(
  inventory: ReverseInventory,
  options: ReverseSynthesisOptions = {},
): ReverseSynthesis | null {
  const root = options.root ?? 'wye';
  const layout = new ExactLayout();
  const ports: ReversePort[] = [];
  const initialRefs: { id: number; ref: PortRef }[] = [];
  let remaining: ReverseInventory = { ...inventory };
  if (root === 'wye') {
    if (remaining.switch < 3) return null;
    const wye = placeWye(layout, null);
    if (!wye) return null;
    remaining = { ...remaining, switch: remaining.switch - 3 };
    const defs = [
      { id: 0, stem: wye.stems.a, role: undefined },
      { id: 1, stem: wye.stems.b, role: 'b' as const },
      { id: 2, stem: wye.stems.c, role: 'c' as const },
    ];
    for (const def of defs) {
      ports.push({
        id: def.id,
        pose: layout.port(def.stem.piece, def.stem.port),
        ...(def.role ? { wye: 0, role: def.role } : {}),
      });
      initialRefs.push({ id: def.id, ref: def.stem });
    }
  } else {
    if (remaining.crossing < 1) return null;
    const c = layout.place(CROSSING, Alg.zero, Alg.zero, Alg.zero, 0);
    remaining = { ...remaining, crossing: remaining.crossing - 1 };
    for (const p of CROSSING.ports) {
      if (p.kind === 'sealed') continue;
      const id = ports.length;
      ports.push({ id, pose: layout.port(c.id, p.id) });
      initialRefs.push({ id, ref: { piece: c.id, port: p.id } });
    }
  }

  const rootSwitchCost = root === 'wye' ? 3 : 0;
  const result = reverseClosureFeasible(ports, remaining, {
    ...options,
    minSwitches:
      options.minSwitches !== undefined
        ? Math.max(0, options.minSwitches - rootSwitchCost)
        : undefined,
    wantPlan: true,
  });
  if (result.status !== 'closed' || !result.plan?.length) return null;
  const built = buildReversePlan(layout, initialRefs, result.plan);
  if (!built.ok) return null;
  if (!validateExactLayout(layout).ok) return null;
  let converted: { pieces: PieceModel[]; joints: Joint[] };
  try {
    converted = convert(layout);
  } catch {
    return null;
  }
  if (hasCollisions(converted.pieces, converted.joints)) return null;
  const check = checkLayout(converted.pieces, converted.joints, {
    piece: 0,
    entry: root === 'crossing' ? 'a' : 'stem',
  });
  if (!check.ok) return null;
  const counts = countPieces(converted.pieces);
  return {
    layout,
    plan: result.plan,
    pieces: converted.pieces,
    joints: converted.joints,
    counts,
    total:
      counts.straight +
      counts.curve +
      counts.switch +
      counts.level +
      counts.crossing +
      counts.bridge * 4,
    fingerprint: layoutFingerprint(converted.pieces),
    check,
    nodes: result.nodes,
  };
}
