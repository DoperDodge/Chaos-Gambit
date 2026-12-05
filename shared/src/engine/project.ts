/**
 * Projection / redaction — the anti-cheat core (§7.9). `projectFor(state, side)` is the only
 * thing ever sent to a client. `PlayerView` is a separate type from `GameState`, so a leak of
 * hidden fields fails to compile instead of failing silently.
 */
import type { Emitted, GameEvent } from './events.js';
import { buildPosition, inCheck } from './movegen.js';
import { legalMovesFor } from './rules.js';
import { DISCARD_SET_AFTER, phaseOf, setAge, type Phase } from './state.js';
import type {
  CardInstance,
  Controller,
  Effect,
  ExtraMove,
  GameConfig,
  GameResult,
  GameState,
  JsonObject,
  PieceRecord,
  PieceType,
  PlayerStatus,
  PrimedCard,
  Rarity,
  RealmState,
  Side,
  Status,
} from './types.js';

export interface PieceView {
  id: number;
  type: PieceType;
  baseType: PieceType;
  color: Side;
  ctrl: Controller;
  board: number;
  sq: number;
  moved: boolean;
  st: Status[];
  noPromote?: boolean;
  /** The owner's own-turn number of its last chess move (public; Gravity Crush). */
  lastMoved?: number;
  /** Starting square (public; cards that send pieces home). */
  origin: number;
}

export type EffectView = Omit<Effect, 'born'> & { fresh: boolean };

export interface FaceDownView {
  /** Present for the owner (and when revealed to the viewer). */
  iid?: number;
  id?: string;
  sq?: number;
  board?: number;
  pieceId?: number;
  choice?: string;
  /** Remaining turns before expiry (owner only). */
  n?: number;
  /** Owner only: own turns until it can be discarded (0 = it can be now). */
  discardIn?: number;
  /** Index in set order (public): tokens are shown in order. */
  slot: number;
  revealed?: boolean;
}

export interface WheelView {
  rarity: Rarity;
  wedge: number;
  wheel: string;
  /** Only for the owner. */
  card?: CardInstance;
  canReroll?: boolean;
}

export interface SeatView {
  side: Side;
  handCount: number;
  /** Own hand, or the opponent's while a Peek-style reveal is active. */
  hand?: CardInstance[];
  faceDown: FaceDownView[];
  primed: PrimedCard[];
  slots: number;
  redrawTokens: number;
  captured: PieceRecord[];
  st: PlayerStatus[];
  noCastle: boolean;
  pendingWheel: WheelView[];
  extraTurns: number;
  /** Own seat only. */
  spinsSinceEpic?: number;
  lastMove: PlayerStateLastMove;
  /**
   * Own seat only: why each blocked hand/primed card can't be played right now, computed on the
   * full server state (the client's reconstructed state lacks snapshots and fogged pieces).
   */
  blocked?: Record<string, string>;
}

type PlayerStateLastMove = { pid: number; from: number; to: number; capture: boolean; seq: number } | null;

export interface LegalMove {
  board: number;
  from: number;
  to: number;
  promo?: boolean;
  cap?: boolean;
  castle?: boolean;
  ep?: boolean;
  /** A No Limits dash (M10, sent as DASH): one path that gets there; the player may run another. */
  path?: number[];
  /** The dash also strikes on its first step (the square `path[0]`). */
  cap1?: boolean;
}

export interface TurnView {
  seq: number;
  side: Side;
  ownTurn: [number, number];
  round: number;
  ply: number;
  phase: Phase;
  cardsPlayed: number;
  cardCap: number;
  moved: boolean;
  extra: ExtraMove[];
  lastChance: { kind: 'mate' | 'stalemate' } | null;
  inCheck: Side | null;
  noProgress: number;
  lastMove: GameState['turn']['lastMove'];
}

export interface PromptView {
  id: number;
  side: Side;
  k: string;
  optional: boolean;
  d: JsonObject;
}

export interface PlayerView {
  v: number;
  me: Side;
  config: GameConfig;
  boards: { w: number; h: number }[];
  pieces: PieceView[];
  effects: EffectView[];
  realm: RealmState | null;
  turn: TurnView;
  players: [SeatView, SeatView];
  /** Legal moves for the viewer when it is their move (main board or realm). */
  legal: LegalMove[];
  prompt: PromptView | null;
  drawOffer: Side | null;
  result: GameResult | null;
  /** Fog of War: squares the viewer can see (absent = everything). */
  fog?: number[];
  /** Squares hidden effects of the viewer occupy are already in `effects`. */
  ep: { board: number; sq: number } | null;
}

// ---------------------------------------------------------------------------------------------
// Visibility helpers (extended by the card layer through `VISIBILITY` hooks)
// ---------------------------------------------------------------------------------------------

export interface VisibilityHooks {
  /** Squares `viewer` can see on the main board, or null for everything (Fog of War). */
  visibleSquares?(s: GameState, viewer: Side): Set<number> | null;
  /** Does `viewer` currently see the opponent's hand? */
  seesHand?(s: GameState, viewer: Side): boolean;
  /** Does `viewer` see the identity of the opponent's face-down card? */
  seesFaceDown?(s: GameState, viewer: Side, iid: number): boolean;
  /** Extra card-play allowance this turn (Double Hand etc.). */
  cardCap?(s: GameState): number;
  /** Why `side` cannot play hand card `iid` now (null = playable). */
  blockReason?(s: GameState, side: Side, iid: number): string | null;
  /** Why `side` cannot activate primed card `iid` now (null = activatable). */
  activateReason?(s: GameState, side: Side, iid: number): string | null;
}

export const VISIBILITY: VisibilityHooks = {};

function cardCap(s: GameState): number {
  return VISIBILITY.cardCap ? VISIBILITY.cardCap(s) : s.config.cardsPerTurn + s.turn.bonusCards;
}

export interface ProjectOptions {
  /** Game over: reveal every hidden card, trap and mine to the viewer (§10.7). */
  reveal?: boolean;
}

function projectSeat(
  s: GameState,
  seat: Side,
  viewer: Side,
  opts: ProjectOptions,
  visible: (board: number, sq: number) => boolean,
): SeatView {
  const p = s.players[seat];
  const own = seat === viewer;
  const seesHand = own || !!opts.reveal || !!VISIBILITY.seesHand?.(s, viewer);
  const faceDown: FaceDownView[] = p.faceDown.map((fd, slot) => {
    const sees =
      own || !!opts.reveal || !!VISIBILITY.seesFaceDown?.(s, viewer, fd.iid) || !!fd.seenBy?.includes(viewer);
    if (!sees) return { slot };
    const v: FaceDownView = { slot, iid: fd.iid, id: fd.id };
    if (own) {
      if (fd.sq !== undefined) v.sq = fd.sq;
      if (fd.board !== undefined) v.board = fd.board;
      if (fd.pieceId !== undefined) v.pieceId = fd.pieceId;
      if (fd.choice !== undefined) v.choice = fd.choice;
      v.n = fd.n;
      v.discardIn = Math.max(0, DISCARD_SET_AFTER - setAge(s, seat, fd));
    } else v.revealed = true;
    return v;
  });
  const view: SeatView = {
    side: seat,
    handCount: p.hand.length,
    faceDown,
    primed: p.primed.map((x) => ({ ...x })),
    slots: p.slots,
    redrawTokens: p.redrawTokens,
    captured: p.captured.map((c) => ({ ...c })),
    st: p.st.map((x) => ({ ...x })),
    noCastle: p.noCastle,
    pendingWheel: p.pendingWheel.map((w) =>
      own
        ? {
            rarity: w.rarity,
            wedge: w.wedge,
            wheel: w.wheel,
            card: { ...w.card },
            ...(w.canReroll ? { canReroll: true } : {}),
          }
        : { rarity: w.rarity, wedge: w.wedge, wheel: w.wheel },
    ),
    extraTurns: p.extraTurns,
    // Under Fog of War the opponent's last move is only shown when both ends are visible.
    lastMove:
      p.lastMove && (own || (visible(0, p.lastMove.from) && visible(0, p.lastMove.to)))
        ? { ...p.lastMove }
        : null,
  };
  if (seesHand) view.hand = p.hand.map((c) => ({ ...c }));
  if (own) {
    view.spinsSinceEpic = p.spinsSinceEpic;
    if (VISIBILITY.blockReason && !s.result) {
      const blocked: Record<string, string> = {};
      for (const c of p.hand) {
        const r = VISIBILITY.blockReason(s, seat, c.iid);
        if (r) blocked[c.iid] = r;
      }
      for (const c of p.primed) {
        const r = VISIBILITY.activateReason?.(s, seat, c.iid);
        if (r) blocked[c.iid] = r;
      }
      view.blocked = blocked;
    }
  }
  return view;
}

export function projectFor(s: GameState, viewer: Side, opts: ProjectOptions = {}): PlayerView {
  const fogSet = opts.reveal ? null : (VISIBILITY.visibleSquares?.(s, viewer) ?? null);
  const visible = (board: number, sq: number) => board !== 0 || !fogSet || fogSet.has(sq);
  const pieces: PieceView[] = [];
  for (const p of s.pieces) {
    if (p.sq < 0) continue;
    if (!visible(p.board, p.sq) && p.ctrl !== viewer && p.color !== viewer) continue;
    const pv: PieceView = {
      id: p.id,
      type: p.type,
      baseType: p.baseType,
      color: p.color,
      ctrl: p.ctrl,
      board: p.board,
      sq: p.sq,
      moved: p.moved,
      st: p.st.map((x) => ({ ...x })),
      origin: p.origin,
    };
    if (p.noPromote) pv.noPromote = true;
    if (p.lastMoved !== undefined) pv.lastMoved = p.lastMoved;
    pieces.push(pv);
  }
  const effects: EffectView[] = [];
  for (const e of s.effects) {
    if (e.hidden && e.owner !== viewer && !opts.reveal) continue;
    const { born, ...rest } = e;
    effects.push({ ...structuredCopy(rest), fresh: born === s.turn.seq });
  }
  const ph = phaseOf(s);
  const actor = ph === 'realm' ? s.realm!.toMove : s.turn.side;
  const legal: LegalMove[] =
    actor === viewer && (ph === 'main' || ph === 'extra' || ph === 'realm')
      ? legalMovesFor(s, viewer).map((m) => {
          const lm: LegalMove = { board: m.board, from: m.from, to: m.to };
          if (m.promo) lm.promo = true;
          if (m.cap !== undefined) lm.cap = true;
          if (m.castle) lm.castle = true;
          if (m.ep) lm.ep = true;
          if (m.path) lm.path = [...m.path];
          if (m.cap1 !== undefined) lm.cap1 = true;
          return lm;
        })
      : [];
  // de-duplicate promotion variants (one entry per from/to; per outcome for dashes)
  const seen = new Set<string>();
  const legalDedup = legal.filter((m) => {
    const k = `${m.board}:${m.from}:${m.to}${m.path ? `:d${m.cap1 ? m.path[0] : ''}` : ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const pos = buildPosition(s, 0);
  const checkSide: Side | null = inCheck(pos, s.turn.side) ? s.turn.side : null;
  const view: PlayerView = {
    v: s.v,
    me: viewer,
    config: { ...s.config, wheelWeights: { ...s.config.wheelWeights } },
    boards: s.boards.map((b) => ({ w: b.w, h: b.h })),
    pieces,
    effects,
    realm: s.realm ? structuredCopy(s.realm) : null,
    turn: {
      seq: s.turn.seq,
      side: s.turn.side,
      ownTurn: [s.turn.ownTurn[0], s.turn.ownTurn[1]],
      round: s.turn.round,
      ply: s.turn.ply,
      phase: ph,
      cardsPlayed: s.turn.cardsPlayed,
      cardCap: cardCap(s),
      moved: s.turn.moved,
      extra: s.turn.extra.map((e) => ({ ...e })),
      lastChance: s.turn.lastChance ? { ...s.turn.lastChance } : null,
      inCheck: checkSide,
      noProgress: s.turn.noProgress,
      lastMove:
        s.turn.lastMove &&
        visible(s.turn.lastMove.board, s.turn.lastMove.from) &&
        visible(s.turn.lastMove.board, s.turn.lastMove.to)
          ? { ...s.turn.lastMove }
          : null,
    },
    players: [projectSeat(s, 0, viewer, opts, visible), projectSeat(s, 1, viewer, opts, visible)],
    legal: legalDedup,
    prompt:
      s.prompt && s.prompt.side === viewer
        ? structuredCopy(s.prompt)
        : s.prompt
          ? { ...s.prompt, d: {} }
          : null,
    drawOffer: s.drawOffer,
    result: s.result ? { ...s.result } : null,
    ep: s.ep && visible(s.ep.board, s.ep.sq) ? { board: s.ep.board, sq: s.ep.sq } : null,
  };
  if (fogSet) view.fog = [...fogSet].sort((a, b) => a - b);
  return view;
}

function structuredCopy<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

// ---------------------------------------------------------------------------------------------
// Event redaction
// ---------------------------------------------------------------------------------------------

export interface EventFilterHooks {
  /** Drop or rewrite a public event for `viewer` (Fog of War). Return null to drop. */
  filterPublic?(s: GameState, viewer: Side, ev: GameEvent): GameEvent | null;
}
export const EVENT_FILTERS: EventFilterHooks = {};

/** Events as `viewer` may see them (private payloads swapped for their redacted versions). */
export function eventsFor(s: GameState, viewer: Side, events: readonly Emitted[]): GameEvent[] {
  const out: GameEvent[] = [];
  for (const e of events) {
    let ev: GameEvent | null;
    if (e.only === undefined) ev = e.ev;
    else if (e.only === viewer) ev = e.ev;
    else ev = e.other ?? null;
    if (!ev) continue;
    if (EVENT_FILTERS.filterPublic) ev = EVENT_FILTERS.filterPublic(s, viewer, ev);
    if (ev) out.push(ev);
  }
  return out;
}
