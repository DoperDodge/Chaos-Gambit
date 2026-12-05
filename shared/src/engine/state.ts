import { emptyBoard, sqAt } from './board.js';
import { rngFromSeed } from './rng.js';
import type { GameConfig, GameState, Piece, PieceType, PlayerState, SetCard, Side } from './types.js';

export function newPlayer(side: Side, config: GameConfig): PlayerState {
  return {
    side,
    hand: [],
    faceDown: [],
    primed: [],
    slots: config.slots,
    redrawTokens: 0,
    spinsSinceEpic: 0,
    captured: [],
    st: [],
    discardCount: 0,
    noCastle: false,
    pendingWheel: [],
    extraTurns: 0,
    lastMove: null,
  };
}

/** A state with an empty 8x8 main board and no turn started yet. */
export function blankState(config: GameConfig, seed: readonly number[]): GameState {
  return {
    v: 0,
    rng: rngFromSeed(seed),
    nextId: 1,
    config,
    players: [newPlayer(0, config), newPlayer(1, config)],
    boards: [emptyBoard(8, 8)],
    pieces: [],
    effects: [],
    realm: null,
    realmSeq: 0,
    reveals: [],
    turn: {
      seq: 0,
      side: 0,
      ownTurn: [0, 0],
      round: 1,
      ply: 0,
      cardsPlayed: 0,
      bonusCards: 0,
      moved: false,
      extra: [],
      mateChecked: false,
      inCheck: false,
      lastChance: null,
      noProgress: 0,
      lastMove: null,
      hastedUsed: [],
      captures: 0,
    },
    ep: null,
    prompt: null,
    drawOffer: null,
    history: { snaps: [], reps: [] },
    result: null,
  };
}

export function addPiece(
  state: GameState,
  type: PieceType,
  color: Side,
  board: number,
  sq: number,
  extra: Partial<Piece> = {},
): Piece {
  const p: Piece = {
    id: state.nextId++,
    type,
    baseType: type,
    color,
    ctrl: color,
    board,
    sq,
    moved: false,
    origin: sq,
    st: [],
    ...extra,
  };
  const b = state.boards[board]!;
  if (b.cells[sq] !== 0) throw new Error(`addPiece: square ${sq} occupied`);
  b.cells[sq] = p.id;
  state.pieces.push(p);
  return p;
}

const BACK: readonly PieceType[] = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];

export function setupStandard(state: GameState): void {
  for (let f = 0; f < 8; f++) addPiece(state, BACK[f]!, 0, 0, sqAt(8, f, 0));
  for (let f = 0; f < 8; f++) addPiece(state, 'P', 0, 0, sqAt(8, f, 1));
  for (let f = 0; f < 8; f++) addPiece(state, 'P', 1, 0, sqAt(8, f, 6));
  for (let f = 0; f < 8; f++) addPiece(state, BACK[f]!, 1, 0, sqAt(8, f, 7));
}

/** Fast deep clone for plain JSON data (GameState never contains anything else). */
export function deepClone<T>(x: T): T {
  if (x === null || typeof x !== 'object') return x;
  if (Array.isArray(x)) {
    const n = x.length;
    const out = new Array<unknown>(n);
    for (let i = 0; i < n; i++) out[i] = deepClone(x[i] as unknown);
    return out as T;
  }
  const out: Record<string, unknown> = {};
  for (const k in x as Record<string, unknown>) {
    const v = (x as Record<string, unknown>)[k];
    if (v !== undefined) out[k] = deepClone(v);
  }
  return out as T;
}

export const cloneState = (s: GameState): GameState => deepClone(s);

/** Own turns a face-down card has to sit on the table before its owner can discard it (M9). */
export const DISCARD_SET_AFTER = 5;

/** Own turns `fd` has been on the table (0 on the turn it was set). */
export function setAge(s: GameState, side: Side, fd: SetCard): number {
  return s.turn.ownTurn[side] - (fd.own ?? s.turn.ownTurn[side]);
}

export function canDiscardSet(s: GameState, side: Side, fd: SetCard): boolean {
  return setAge(s, side, fd) >= DISCARD_SET_AFTER;
}

export type Phase = 'over' | 'prompt' | 'realm' | 'wheel' | 'extra' | 'main';

/** The phase is derived from state flags, never stored (avoids inconsistent flags). */
export function phaseOf(state: GameState): Phase {
  if (state.result) return 'over';
  if (state.prompt) return 'prompt';
  if (state.realm) return 'realm';
  if (state.players[state.turn.side].pendingWheel.length) return 'wheel';
  if (state.turn.moved) return 'extra';
  return 'main';
}

/** Who is expected to act right now. */
export function actorOf(state: GameState): Side | null {
  const ph = phaseOf(state);
  if (ph === 'over') return null;
  if (ph === 'prompt') return state.prompt!.side;
  if (ph === 'realm') return state.realm!.toMove;
  return state.turn.side;
}
