/**
 * Core engine types. Everything in `GameState` is plain JSON (no functions, Maps or Sets) so a
 * game can be serialized, hashed and replayed bit-for-bit (§7.1).
 */

export type Side = 0 | 1;
export const WHITE: Side = 0;
export const BLACK: Side = 1;
/** Who moves a piece: a player, or 2 = neutral AI (the Dragon in Dragon's Lair). */
export type Controller = Side | 2;
export const NEUTRAL = 2 as const;

/**
 * P N B R Q K plus D = Dragon (neutral realm monster: queen + knight movement) and the two Mythic
 * summons (M9): T = Parry Terry (a queen limited to two squares), U = Bounce Back (one square
 * forward, left or right).
 */
export type PieceType = 'P' | 'N' | 'B' | 'R' | 'Q' | 'K' | 'D' | 'T' | 'U' | 'L';
export type PromoType = 'N' | 'B' | 'R' | 'Q';

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic';
export const RARITIES: readonly Rarity[] = ['common', 'rare', 'epic', 'legendary', 'mythic'];
export type CardClass = 'stage' | 'trap' | 'attack' | 'effect' | 'counter' | 'ritual' | 'realm' | 'chaos';
export const CARD_CLASSES: readonly CardClass[] = [
  'stage',
  'trap',
  'attack',
  'effect',
  'counter',
  'ritual',
  'realm',
  'chaos',
];

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type JsonObject = { [k: string]: Json };

/**
 * Duration units (§6). Ticks happen at the end of turns / at round boundaries, and never at the
 * end of the turn in which the thing was created (`born === turn.seq` is skipped).
 *  - `po`    : the affected piece's controller's turns (statuses like Frozen)
 *  - `own`   : the effect owner's turns (default "N turns")
 *  - `enemy` : the effect owner's opponent's turns
 *  - `round` : round boundaries (after Black's turn when play passes back to White)
 *  - `turn`  : expires at the end of the current turn ("this turn")
 *  - `none`  : permanent until removed
 */
export type TickUnit = 'po' | 'own' | 'enemy' | 'round' | 'turn' | 'none';

export type StatusKind =
  | 'frozen'
  | 'shielded'
  | 'hasted'
  | 'ghost'
  | 'marked'
  | 'doomed'
  | 'slowed'
  | 'disarmed'
  | 'controlled'
  | 'transformed'
  | 'moveAs'
  | 'addMove'
  | 'fuse'
  | 'cloak'
  | 'resolve'
  | 'ironclad'
  | 'hobbled'
  | 'needled'
  | 'provoked'
  | 'linked'
  | 'sentinel'
  | 'brawler'
  | 'sidewinder'
  | 'doubleTime'
  | 'kingStride'
  | 'warriorKing'
  | 'quickStep'
  | 'decoy'
  | 'hunted'
  | 'sanctum'
  | 'rallied'
  | 'shieldAura'
  | 'banished'
  | 'reverseFrozen'
  | 'mimic'
  | 'soulbound'
  // Mythic passives (M9): intrinsic, never cleansed or dispelled.
  | 'parry'
  | 'bounce'
  | 'warded'
  // No Limits (M10): its heat, the run of consecutive own turns it dashed.
  | 'overdrive';

export interface Status {
  id: number;
  k: StatusKind;
  /** Remaining ticks; -1 = until removed. */
  n: number;
  tick: TickUnit;
  /** Side that applied it. */
  by: Side;
  /** turn.seq when applied (ticks skip the creating turn). */
  born: number;
  /** Source card id, if any. */
  src?: string;
  /** Kind-specific value (e.g. moveAs piece type, transform base type). */
  v?: Json;
}

export interface Piece {
  id: number;
  /** Current (effective) type. */
  type: PieceType;
  /** Original type (transforms revert to it). */
  baseType: PieceType;
  /** Owner: captured list, revival, "own back rank". */
  color: Side;
  /** Who moves it (Charm/Possession change this). */
  ctrl: Controller;
  /** Board index (0 = main board). */
  board: number;
  /** Square index on its board; -1 when off-board (Banished / Pocket Dimension). */
  sq: number;
  moved: boolean;
  /** Square it started the game on (or was spawned on). */
  origin: number;
  st: Status[];
  /** Owner's own-turn number when it last moved (Gravity Crush). */
  lastMoved?: number;
  /** Decoy pawn etc. */
  noPromote?: boolean;
  /** Card id that spawned it. */
  spawnedBy?: string;
}

export interface Board {
  w: number;
  h: number;
  /** cells[sq] = piece id, 0 = empty. */
  cells: number[];
}

export interface CardInstance {
  iid: number;
  id: string;
  /** Locked for N more of the owner's turns (0 = not locked). */
  locked?: number;
  /** turn.seq when the lock was applied (that turn's end doesn't count). */
  lockBorn?: number;
  /** Keepsake: can't be discarded, stolen or locked until played. */
  keep?: boolean;
  /** turn.seq when gained (order = age). */
  got: number;
}

export interface SetCard {
  iid: number;
  id: string;
  /** turn.seq when set. */
  born: number;
  /** The owner's own-turn number when it was set (Discard unlocks after DISCARD_SET_AFTER of them). */
  own?: number;
  /** Remaining owner turns before it expires; -1 = never. */
  n: number;
  sq?: number;
  board?: number;
  pieceId?: number;
  choice?: string;
  /** Sides that can see this card's identity (Sweep / All-Seeing Eye). */
  seenBy?: Side[];
  d?: JsonObject;
}

export interface PrimedCard {
  iid: number;
  id: string;
  born: number;
  /** Remaining owner turns in the activation window. */
  n: number;
  d?: JsonObject;
}

export type Fate = 'captured' | 'destroyed' | 'sacrificed' | 'realm';
export interface PieceRecord {
  id: number;
  type: PieceType;
  color: Side;
  origin: number;
  fate: Fate;
  /** turn.seq when lost. */
  seq: number;
}

export type PlayerStatusKind =
  | 'silenced'
  | 'jammed'
  | 'extraCard'
  | 'slotBonus'
  | 'wheelRareBoost'
  | 'wheelCommonReroll'
  | 'wheelMinRare'
  | 'foresight'
  | 'looter'
  | 'bloodlust'
  | 'necromancy'
  | 'chronoBubble'
  | 'doubleOrNothing'
  | 'safetyNet'
  | 'scapegoat'
  | 'forcedMover'
  | 'pendingExtraMove'
  | 'peek'
  | 'cantCard'
  | 'pendingRevive';

export interface PlayerStatus {
  id: number;
  k: PlayerStatusKind;
  n: number;
  tick: TickUnit;
  by: Side;
  born: number;
  src?: string;
  v?: Json;
}

export interface PendingWheel {
  card: CardInstance;
  rarity: Rarity;
  wedge: number;
  /** The player may still reroll once (Foresight). */
  canReroll?: boolean;
  /** Wheel kind for the animation ('normal' | 'cr' | 'altar' ...). */
  wheel: string;
}

export interface PlayerState {
  side: Side;
  hand: CardInstance[];
  faceDown: SetCard[];
  primed: PrimedCard[];
  slots: number;
  redrawTokens: number;
  spinsSinceEpic: number;
  captured: PieceRecord[];
  st: PlayerStatus[];
  discardCount: number;
  noCastle: boolean;
  /** Queue of wheel results waiting for Swap/Decline (normally 0 or 1). */
  pendingWheel: PendingWheel[];
  /** Extra turns to take right after the current one (Time Stop). */
  extraTurns: number;
  /** This player's most recent chess move (Take Back). */
  lastMove: { pid: number; from: number; to: number; capture: boolean; seq: number } | null;
}

/** A persistent zone, rule-world, hazard or trigger. Behaviour lives in the effect registry. */
export interface Effect {
  id: number;
  /** Registry key. */
  k: string;
  owner: Side;
  src?: string;
  board: number;
  sqs?: number[];
  pid?: number;
  n: number;
  tick: TickUnit;
  born: number;
  /** Only the owner can see it (trap squares, mines). */
  hidden?: boolean;
  d?: JsonObject;
}

export interface Reveal {
  id: number;
  /** Who gains the view. */
  to: Side;
  what: 'hand' | 'faceDown';
  n: number;
  tick: TickUnit;
  born: number;
}

export interface RealmState {
  /** Card id that opened it. */
  card: string;
  kind: string;
  caster: Side;
  board: number;
  /** Side to move inside the realm. */
  toMove: Side;
  /** Caster turns left inside the realm. */
  casterTurnsLeft: number;
  casterTurnsTaken: number;
  /** Borrowed piece id -> original main-board square. */
  returnMap: Array<[number, number]>;
  /** Realm-specific data (e.g. target piece, dragon id). */
  d: JsonObject;
}

export interface Prompt {
  id: number;
  /** Who must answer. */
  side: Side;
  /** Prompt handler key (registry). */
  k: string;
  optional: boolean;
  d: JsonObject;
}

export interface ExtraMove {
  /** Restrict to this piece. */
  piece?: number;
  noCapture?: boolean;
  noCheck?: boolean;
  src?: string;
}

export interface TurnState {
  /** Global turn counter (increments every turn start). */
  seq: number;
  side: Side;
  /** Own-turn counters per side (1-indexed once started). */
  ownTurn: [number, number];
  round: number;
  /** Total plies (chess moves) made. */
  ply: number;
  cardsPlayed: number;
  /** Extra card plays granted this turn (Double Hand). */
  bonusCards: number;
  /** The main chess move has been made (or replaced by a consumesMove card). */
  moved: boolean;
  /** Extra moves available after the main move. */
  extra: ExtraMove[];
  /** Mate/stalemate/draw evaluation done for the current position of this turn. */
  mateChecked: boolean;
  /** Side to move was in check at the last evaluation (CHECK is emitted on transitions). */
  inCheck: boolean;
  lastChance: { kind: 'mate' | 'stalemate' } | null;
  /** Plies since the last capture / pawn move / card play. */
  noProgress: number;
  lastMove: { board: number; from: number; to: number; pid: number; capture: boolean } | null;
  /** Pieces that already used their Hasted extra move this turn. */
  hastedUsed: number[];
  /** Captures made this turn (Bloodlust etc.). */
  captures: number;
}

export type ResultReason =
  | 'checkmate'
  | 'resign'
  | 'timeout'
  | 'forfeit'
  | 'stalemate'
  | 'agreement'
  | 'insufficient'
  | 'repetition'
  | 'noProgress';

export interface GameResult {
  winner: Side | null;
  reason: ResultReason;
}

export interface Snapshot {
  seq: number;
  side: Side;
  pieces: Piece[];
  boards: Board[];
  effects: Effect[];
  captured: [PieceRecord[], PieceRecord[]];
  ep: EnPassant | null;
  noCastle: [boolean, boolean];
  realmSeq: number;
}

export interface EnPassant {
  board: number;
  /** Square a capturing pawn moves to. */
  sq: number;
  /** The pawn that can be captured. */
  pid: number;
}

export interface GameConfig {
  mode: string;
  cards: boolean;
  wheelEvery: number;
  slots: number;
  wheelWeights: Record<Rarity, number>;
  pityAfter: number;
  redrawEvery: number;
  cardsPerTurn: number;
  faceDownMax: number;
  counterExpiryTurns: number;
  noProgressPlies: number;
  publicRarity: boolean;
  disableLegendary: boolean;
  /** Lobby option: the wheel never lands on Mythic (M9). */
  disableMythic: boolean;
  /** Per-move timer in seconds (0 = off). Enforced by the server, not the engine. */
  timer: number;
  /** Optional allow-list of card ids (Sandbox / wave fuzz). Empty = whole catalog. */
  cardPool?: string[];
}

export interface GameState {
  /** Increments on every applied action. */
  v: number;
  rng: [number, number, number, number];
  nextId: number;
  config: GameConfig;
  players: [PlayerState, PlayerState];
  boards: Board[];
  pieces: Piece[];
  effects: Effect[];
  realm: RealmState | null;
  /** turn.seq of the last realm exit (Time Rewind can't cross it). */
  realmSeq: number;
  reveals: Reveal[];
  turn: TurnState;
  ep: EnPassant | null;
  prompt: Prompt | null;
  drawOffer: Side | null;
  history: { snaps: Snapshot[]; reps: string[] };
  result: GameResult | null;
}

/** Card target picks (client -> server), validated against the card's TargetSpec[]. */
export type Pick =
  | { k: 'piece'; id: number }
  | { k: 'sq'; sq: number }
  | { k: 'area'; sq: number }
  | { k: 'line'; axis: 'rank' | 'file'; i: number }
  | { k: 'squares'; sqs: number[] }
  | { k: 'type'; t: PieceType }
  | { k: 'card'; iid: number }
  | { k: 'cap'; i: number }
  | { k: 'choice'; i: number };

export interface Move {
  board: number;
  from: number;
  to: number;
  pid: number;
  /** Captured piece id (incl. en passant). */
  cap?: number;
  capSq?: number;
  promo?: PromoType;
  castle?: { rid: number; rfrom: number; rto: number };
  ep?: boolean;
  double?: boolean;
  /**
   * The victim is a Parry Terry with his parry up (M9): 1 = the capturer is destroyed instead,
   * 2 = the capture is only blocked (the capturer is Shielded or Warded). Either way nothing moves.
   */
  parry?: 1 | 2;
  /**
   * A No Limits dash (M10): every square it steps on after `from`, in order (the last is `to`).
   * Its strikes: `cap1` on the first step (its square is `path[0]`) when the dash goes on, and
   * the usual `cap` on the last step.
   */
  path?: number[];
  cap1?: number;
}

export const otherSide = (s: Side): Side => (s === 0 ? 1 : 0);
