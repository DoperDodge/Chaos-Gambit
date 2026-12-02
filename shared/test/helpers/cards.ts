import {
  apply,
  applyOrThrow,
  createGame,
  makeConfig,
  parseSq,
  pieceAt,
  seedFromInt,
  type Action,
  type ApplyResult,
  type GameConfig,
  type GameState,
  type Pick,
  type PromoType,
  type Side,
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
