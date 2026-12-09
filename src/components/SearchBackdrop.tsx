import { useEffect, useRef, useState } from 'react';
import {
  placementFromPort,
  worldPort,
  type PartKind,
  type Pose,
} from '../domain/geometry';
import type { PieceModel } from '../domain/types';
import { PieceShape } from './PieceShape';

const BOUNDS = { minX: -700, maxX: 700, minY: -420, maxY: 420 };
const VIEW = '-760 -460 1520 920';

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Assembly {
  pieces: PieceModel[];
  layers: number[];
  cursor: Pose;
  rng: () => number;
  nextId: number;
  sinceSwitch: number;
  layer: number;
  lastTurn: 'L' | 'R' | 'S';
}

function inside(p: Pose): boolean {
  const margin = 60;
  return (
    p.x >= BOUNDS.minX + margin &&
    p.x <= BOUNDS.maxX - margin &&
    p.y >= BOUNDS.minY + margin &&
    p.y <= BOUNDS.maxY - margin
  );
}

function centreDistance(p: Pose): number {
  const nx = p.x / (BOUNDS.maxX - BOUNDS.minX);
  const ny = p.y / (BOUNDS.maxY - BOUNDS.minY);
  return Math.hypot(nx, ny);
}

function addPiece(
  state: Assembly,
  kind: PartKind,
  entry: string,
  nextPort: string,
): void {
  const pose = placementFromPort(kind, entry, state.cursor);
  const piece: PieceModel = {
    id: state.nextId++,
    kind,
    x: pose.x,
    y: pose.y,
    heading: pose.heading,
    ports: {},
    switchState: 0,
  };
  state.pieces.push(piece);
  state.layers.push(state.layer);
  state.cursor = worldPort(kind, piece, nextPort);
}

function addSwitch(state: Assembly): void {
  const pose = placementFromPort('switch', 'stem', state.cursor);
  const left = worldPort('switch', pieceBase(pose, 'switch', state.nextId), 'l');
  const right = worldPort('switch', pieceBase(pose, 'switch', state.nextId), 'r');
  const leftInside = inside(left);
  const rightInside = inside(right);
  const branch =
    leftInside && !rightInside
      ? 'l'
      : rightInside && !leftInside
        ? 'r'
        : centreDistance(left) <= centreDistance(right)
          ? 'l'
          : 'r';
  state.layer++;
  addPiece(state, 'switch', 'stem', branch);
  state.sinceSwitch = 0;
  state.lastTurn = 'S';
}

function pieceBase(
  pose: { x: number; y: number; heading: number },
  kind: PartKind,
  id: number,
): PieceModel {
  return {
    id,
    kind,
    x: pose.x,
    y: pose.y,
    heading: pose.heading,
    ports: {},
    switchState: 0,
  };
}

function step(state: Assembly): void {
  const nearEdge =
    state.cursor.x < BOUNDS.minX + 100 ||
    state.cursor.x > BOUNDS.maxX - 100 ||
    state.cursor.y < BOUNDS.minY + 100 ||
    state.cursor.y > BOUNDS.maxY - 100;
  if ((nearEdge && state.sinceSwitch >= 2) || state.sinceSwitch >= 6) {
    addSwitch(state);
    return;
  }

  const options: {
    kind: PartKind;
    entry: string;
    next: string;
    turn: 'L' | 'R' | 'S';
  }[] = [];
  const straightKind: PartKind = state.rng() < 0.03 ? 'level' : 'straight';
  options.push({ kind: straightKind, entry: 'a', next: 'b', turn: 'S' });
  options.push({ kind: 'curve', entry: 'a', next: 'b', turn: 'L' });
  options.push({ kind: 'curve', entry: 'b', next: 'a', turn: 'R' });

  const valid = options.filter((option) => {
    const pose = placementFromPort(option.kind, option.entry, state.cursor);
    const end = worldPort(
      option.kind,
      pieceBase(pose, option.kind, state.nextId),
      option.next,
    );
    return inside(end);
  });
  if (!valid.length) {
    addSwitch(state);
    return;
  }

  const nearCentre = centreDistance(state.cursor) < 0.28;
  const weighted = valid.map((option) => {
    let weight = 1;
    if (option.turn === state.lastTurn) weight += 1.4;
    if (option.turn === 'S') weight += nearCentre ? 0.6 : 0.1;
    if (option.kind === 'level') weight += 0.2;
    const pose = placementFromPort(option.kind, option.entry, state.cursor);
    const end = worldPort(
      option.kind,
      pieceBase(pose, option.kind, state.nextId),
      option.next,
    );
    if (nearEdge) weight += 2 / (0.4 + centreDistance(end));
    return { option, weight: weight * (0.6 + state.rng()) };
  });
  const total = weighted.reduce((sum, item) => sum + item.weight, 0);
  let roll = state.rng() * total;
  let chosen = weighted[0].option;
  for (const item of weighted) {
    roll -= item.weight;
    if (roll <= 0) {
      chosen = item.option;
      break;
    }
  }

  addPiece(state, chosen.kind, chosen.entry, chosen.next);
  state.lastTurn = chosen.turn;
  state.sinceSwitch++;
}

function makeAssembly(): Assembly {
  const seed = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
  const rng = makeRng(seed);
  const heading = Math.floor(rng() * 12) * 30;
  const state: Assembly = {
    pieces: [],
    layers: [],
    cursor: { x: 0, y: 0, h: heading },
    rng,
    nextId: 0,
    sinceSwitch: 0,
    layer: 0,
    lastTurn: 'S',
  };
  // Первая деталь — всегда в центре, затем сборка идёт от неё.
  addPiece(state, 'curve', 'a', 'b');
  return state;
}

/**
 * Экран загрузки: трек собирается деталь за деталью. Это не кадр солвера,
 * а непрерывная демонстрационная сборка, которая не прыгает между
 * кандидатами. У края площадки ставится стрелка, и путь продолжается
 * от её ветки.
 */
export function SearchBackdrop() {
  const assembly = useRef<Assembly | null>(null);
  if (!assembly.current) assembly.current = makeAssembly();
  const [revealed, setRevealed] = useState(1);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const state = assembly.current!;
      while (state.pieces.length < revealed + 12) {
        step(state);
      }
      setRevealed((value) =>
        Math.min(state.pieces.length, value + 1),
      );
    }, 80);
    return () => window.clearInterval(timer);
  }, [revealed]);

  const visible = assembly.current.pieces.slice(0, revealed);
  const visibleLayers = assembly.current.layers.slice(0, revealed);
  const latest = visible[visible.length - 1];
  const latestLayer = visibleLayers[visibleLayers.length - 1] ?? 0;
  const renderPiece = (piece: PieceModel, isLatest: boolean, layer = 0) => (
    <g
      key={piece.id}
      transform={`translate(${piece.x} ${-piece.y}) rotate(${-piece.heading}) scale(1,-1)`}
    >
      <g className={`search-piece ${isLatest ? 'is-latest' : layer < latestLayer ? 'is-older' : 'is-past'}`}>
        <PieceShape
          kind={piece.kind}
          bridgeSpan={piece.bridgeSpan}
          switchState={piece.switchState}
        />
      </g>
    </g>
  );

  return (
    <>
      <div className="search-backdrop" aria-hidden="true">
        <svg viewBox={VIEW} preserveAspectRatio="xMidYMid meet">
          {visible.map((piece, index) => renderPiece(piece, false, visibleLayers[index]))}
        </svg>
      </div>
      <div className="search-latest-layer" aria-hidden="true">
        <svg viewBox={VIEW} preserveAspectRatio="xMidYMid meet">
          {latest && renderPiece(latest, true, latestLayer)}
        </svg>
      </div>
    </>
  );
}
