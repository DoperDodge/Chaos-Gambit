import {
  addStatus,
  apply,
  applyOrThrow,
  EventLog,
  createGame,
  legalMovesFor,
  makeConfig,
  parseSq,
  pieceAt,
  rngFromSeed,
  rngInt,
  seedFromInt,
  type Action,
  type ApplyResult,
  type GameConfig,
  type GameState,
  type Pick,
  type PieceType,
  type PromoType,
  type Side,
  type StatusKind,
} from '../../src/index.js';

/** A card-mode game with fixed hands and the wheel switched off (deterministic tests). */
export function cardGame(
  o: { fen?: string; seed?: number; hands?: [string[], string[]]; config?: Partial<GameConfig> } = {},
): GameState {
  const s = createGame(
    makeConfig('normal', { wheelEvery: 0, redrawEvery: 0, ...o.config }),
    seedFromInt(o.seed ?? 1),
    o.fen ? { fen: o.fen } : {},
  );
  o.hands?.forEach((ids, side) => {
    for (const id of ids) s.players[side as Side].hand.push({ iid: s.nextId++, id, got: 0 });
  });
  return s;
}

export function give(s: GameState, side: Side, id: string): number {
  const iid = s.nextId++;
  s.players[side].hand.push({ iid, id, got: 0 });
  return iid;
}

export const P = (s: GameState, sq: string): Pick => {
  const p = pieceAt(s, 0, parseSq(sq));
  if (!p) throw new Error(`no piece on ${sq}`);
  return { k: 'piece', id: p.id };
};
export const Q = (sq: string): Pick => ({ k: 'sq', sq: parseSq(sq) });
export const A = (sq: string): Pick => ({ k: 'area', sq: parseSq(sq) });

export function iidOf(s: GameState, side: Side, id: string): number {
  const c = s.players[side].hand.find((x) => x.id === id);
  if (!c) throw new Error(`${id} not in hand of ${side}`);
  return c.iid;
}

export function tryPlay(s: GameState, side: Side, id: string, picks: Pick[] = []): ApplyResult {
  return apply(s, side, { t: 'PLAY_CARD', iid: iidOf(s, side, id), picks });
}

export function playCardOk(s: GameState, side: Side, id: string, picks: Pick[] = []): GameState {
  return applyOrThrow(s, side, { t: 'PLAY_CARD', iid: iidOf(s, side, id), picks }).state;
}

export function mv(s: GameState, m: string): GameState {
  const action: Action = {
    t: 'MOVE',
    from: parseSq(m.slice(0, 2)),
    to: parseSq(m.slice(2, 4)),
    ...(m[4] ? { promo: m[4].toUpperCase() as PromoType } : {}),
  };
  return applyOrThrow(s, s.turn.side, action).state;
}

export function moves(s: GameState, ...ms: string[]): GameState {
  for (const m of ms) s = mv(s, m);
  return s;
}

export const at = (s: GameState, sq: string) => pieceAt(s, 0, parseSq(sq));

export const eff = (s: GameState, k: string) => s.effects.find((e) => e.k === k);

export const hasSt = (s: GameState, sq: string, k: StatusKind) => !!at(s, sq)?.st.some((x) => x.k === k);

export function canMove(s: GameState, m: string, side: Side = s.turn.side): boolean {
  const from = parseSq(m.slice(0, 2));
  const to = parseSq(m.slice(2, 4));
  return legalMovesFor(s, side).some((x) => x.from === from && x.to === to);
}

export const endTurn = (s: GameState) => applyOrThrow(s, s.turn.side, { t: 'END_TURN' }).state;

export function respond(s: GameState, picks: Pick[] | null): GameState {
  if (!s.prompt) throw new Error('no prompt open');
  return applyOrThrow(s, s.prompt.side, { t: 'PROMPT_RESPONSE', picks }).state;
}

export const SQS = (...names: string[]): Pick => ({ k: 'squares', sqs: names.map((n) => parseSq(n)) });
export const L = (axis: 'rank' | 'file', i: number): Pick => ({ k: 'line', axis, i });
export const TY = (t: PieceType): Pick => ({ k: 'type', t });
export const CARD = (s: GameState, side: Side, id: string): Pick => ({ k: 'card', iid: iidOf(s, side, id) });
export const CAP = (i: number): Pick => ({ k: 'cap', i });

/** Play `plies` random legal moves (seeded), stopping early if the game ends. */
export function pass(s: GameState, plies: number, seed = 1): GameState {
  const rng = rngFromSeed(seedFromInt(seed));
  for (let i = 0; i < plies && !s.result; i++) {
    const ms = legalMovesFor(s, s.turn.side).filter((m) => m.cap === undefined);
    const pool = ms.length ? ms : legalMovesFor(s, s.turn.side);
    const m = pool[rngInt(rng, pool.length)]!;
    s = applyOrThrow(s, s.turn.side, {
      t: 'MOVE',
      from: m.from,
      to: m.to,
      ...(m.promo ? { promo: m.promo } : {}),
    }).state;
  }
  return s;
}

/** Test setup: put a status on the piece at `sq` directly (no card involved). */
export function giveStatus(
  s: GameState,
  sq: string,
  k: StatusKind,
  n: number,
  by: Side,
  allowKing = false,
): void {
  const p = at(s, sq);
  if (!p) throw new Error(`no piece on ${sq}`);
  addStatus({ s, log: new EventLog() }, p, k, { n, by, allowKing, force: true });
}
