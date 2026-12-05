/**
 * Card definition schema (§8.1). Definitions are code (they hold functions); state only ever
 * stores card ids. Rules text comes from `text.ts` (generated from Plan.md Appendix A).
 */
import type { BespokeKey } from './anim.js';
import type { Ctx } from '../engine/registry.js';
import type {
  CardClass,
  CardInstance,
  GameState,
  Pick,
  Piece,
  PieceRecord,
  PieceType,
  PrimedCard,
  Rarity,
  SetCard,
  Side,
} from '../engine/types.js';

export type Placement = 'instant' | 'set' | 'persistent' | 'primed';

/** Read-only context for canPlay / target enumeration. Must not read the opponent's hidden info. */
export interface PlayCtx {
  s: GameState;
  me: Side;
  enemy: Side;
  def: CardDef;
  /** Card instance id (0 when simulated or derived, e.g. Wild Card). */
  iid: number;
}

/** Context while a card resolves: engine ctx (state + event log) plus attribution. */
export interface ResolveCtx extends PlayCtx {
  ctx: Ctx;
  /** Card id used as `src` on statuses/effects/events. */
  src: string;
  /** Scratch space shared by cost() and resolve() of one play. */
  memo: Record<string, unknown>;
}

export type PieceFilter = (c: PlayCtx, p: Piece, picks: readonly Pick[]) => boolean;
export type SquareFilter = (c: PlayCtx, sq: number, picks: readonly Pick[]) => boolean;

interface SpecBase {
  /** Instruction line shown by the target picker. */
  prompt?: string;
  /** The picker may stop here ("up to N"); once skipped, later optional specs are skipped too. */
  optional?: boolean;
  /** Visual hint for the picker: a sacrificed piece is shown in red. */
  role?: 'sacrifice' | 'target' | 'destination';
}

export type TargetSpec = SpecBase &
  (
    | { kind: 'ownPiece' | 'enemyPiece' | 'anyPiece'; filter?: PieceFilter; allowKing?: boolean }
    | { kind: 'emptySquare' | 'square'; filter?: SquareFilter; allowTerrain?: boolean }
    | {
        kind: 'area';
        w: number;
        h: number;
        filter?: (c: PlayCtx, sqs: number[], picks: readonly Pick[]) => boolean;
      }
    | {
        kind: 'line';
        axis: 'rank' | 'file' | 'either';
        filter?: (c: PlayCtx, axis: 'rank' | 'file', i: number, picks: readonly Pick[]) => boolean;
      }
    | {
        kind: 'squares';
        n: number;
        min?: number;
        each?: SquareFilter;
        filter?: (c: PlayCtx, sqs: number[], picks: readonly Pick[]) => boolean;
        /**
         * Every valid full selection, when they are few and structured (e.g. straight runs).
         * Search uses it instead of brute-force combinations and the picker narrows the
         * highlighted squares to those that can still complete one.
         */
        combos?: (c: PlayCtx, picks: readonly Pick[]) => number[][];
      }
    | {
        kind: 'pieceType';
        allowed: PieceType[];
        filter?: (c: PlayCtx, t: PieceType, picks: readonly Pick[]) => boolean;
      }
    | { kind: 'heldCard'; filter?: (c: PlayCtx, card: CardInstance) => boolean }
    | { kind: 'capturedPiece'; filter?: (c: PlayCtx, rec: PieceRecord, i: number) => boolean }
    | { kind: 'choice'; options: string[] }
  );

/** What a counter sees about the card being played. */
export interface PlayedInfo {
  side: Side;
  def: CardDef;
  picks: Pick[];
  /** Pieces of the counter owner the card targets/affects (best effort). */
  targetsOwner: boolean;
  /** First targeted piece of the counter owner, if any (Parry, Rope-a-Dope). */
  targetPiece?: number;
}

export interface CounterDef {
  /** Card-play counter (§8.5). */
  negates?: { rarity: Rarity[] | 'any'; cls?: CardClass[]; mustTargetOwner?: boolean };
  /** Negates a triggering enemy trap of these rarities on the owner's piece (Defuse...). */
  trapRarity?: Rarity[];
  /** Bait & Switch: cancels the first enemy Counter that fires against one of your `rarity` cards. */
  baitSwitch?: Rarity[];
  /** Bluff: never fires. */
  never?: boolean;
  /** Turns before it expires (default config.counterExpiryTurns). */
  expiry?: number;
  /** Extra effect after cancelling a played card. Return 'resolve' to let the played card resolve anyway. */
  onFire?(rc: ResolveCtx, played: PlayedInfo, set: SetCard): void;
  /** Effect when it expires unused (Bluff). */
  onExpire?(rc: ResolveCtx, set: SetCard): void;
}

export type TrapTrigger =
  /** An enemy piece ends a chess move on the trap square. */
  | 'land'
  /** The attached piece is captured. */
  | 'attachedCaptured'
  /** An enemy piece captures one of the owner's pieces (Whistle). */
  | 'ownerCaptured'
  /** An enemy piece is about to capture one of the owner's pieces (Divine Retribution). */
  | 'beforeCapture'
  /** Never triggers by itself (No Man's Land places mines when set). */
  | 'none';

export interface TrapInfo {
  set: SetCard;
  /** The enemy piece that sprang it (intruder / capturer). */
  intruder?: Piece;
  /** The owner's piece involved (attached / captured piece record). */
  victim?: Piece;
  sq?: number;
  /** Where the intruder's move started ('land' traps; Spring Trap). */
  from?: number;
  board: number;
}

export interface TrapDef {
  trigger: TrapTrigger;
  anchor: 'square' | 'piece' | 'none';
  /** Extra condition (e.g. "an enemy pawn landing there"). */
  matches?(rc: ResolveCtx, info: TrapInfo): boolean;
  /** For 'beforeCapture' traps: return the capture verdict. */
  fire(rc: ResolveCtx, info: TrapInfo): void | 'reverse' | 'negate';
  /** Called when set (No Man's Land places its mines). */
  onSet?(rc: ResolveCtx, set: SetCard, picks: Pick[]): void;
  /** Own turns until it expires (default: never). */
  expiry?: number;
}

export interface PrimedDef {
  /** Own turns in the activation window (never the turn it was primed). */
  window: number;
  targets: TargetSpec[];
  canActivate?(c: PlayCtx, primed: PrimedCard): true | string;
  activate(rc: ResolveCtx, picks: Pick[], primed: PrimedCard): void;
}

/** Presentation hints (§11). `template` picks a generic class x rarity animation. */
export interface AnimSpec {
  template: string;
  palette?: string;
  icon?: string;
  primitives?: string[];
  bespoke?: BespokeKey;
}

export interface CardDef {
  id: string;
  name: string;
  rarity: Rarity;
  cls: CardClass;
  text: string;
  /** Clarifications shown in the card sheet / Codex. */
  long?: string;
  flavor?: string;
  /** Emoji / glyph used in the procedural card art. */
  icon: string;
  placement: Placement;
  /** "Free": doesn't use your card play (or your chess move). */
  free?: boolean;
  /** Replaces the chess move (e.g. Snipe): resolving ends the turn. */
  consumesMove?: boolean;
  targets: TargetSpec[];
  /** Cheap, deterministic precondition. true or a reason shown on the greyed-out card. */
  canPlay?(c: PlayCtx): true | string;
  /** Costs paid before the Counter window and never refunded (sacrifices, discards). */
  cost?(rc: ResolveCtx, picks: Pick[]): void;
  resolve(rc: ResolveCtx, picks: Pick[]): void;
  /** Random targets (Wild Card / Wild Magic / Mirror Ward). Defaults to a random valid sequence. */
  autoPick?(c: PlayCtx): Pick[] | null;
  counter?: CounterDef;
  trap?: TrapDef;
  primed?: PrimedDef;
  anim: AnimSpec;
  tags?: string[];
  /** Counts as targeting the opponent's pieces for Counter matching (all Attack cards do). */
  hostile?: boolean;
  /** Can be produced by Wild Card / Wild Magic (needs sensible random targets). */
  wild?: boolean;
}

/** A card the client can show: definition data without functions (Codex, hand). */
export interface CardInfo {
  id: string;
  name: string;
  rarity: Rarity;
  cls: CardClass;
  text: string;
  long?: string;
  flavor?: string;
  icon: string;
  placement: Placement;
  free?: boolean;
  consumesMove?: boolean;
  implemented: boolean;
}
