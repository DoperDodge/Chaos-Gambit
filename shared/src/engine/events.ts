/**
 * Events drive animation and the game log (§7.4). Every emitted event is public unless `only`
 * is set: then only that side receives `ev`, and the other side receives `other` (a redacted
 * version) or nothing. Fog of War filtering happens later, in the projection (project.ts).
 */
import type {
  CardClass,
  Controller,
  GameResult,
  Json,
  PieceType,
  Pick,
  PromoType,
  Rarity,
  Side,
  StatusKind,
} from './types.js';

export type GameEvent =
  | { t: 'TURN_STARTED'; side: Side; seq: number; ownTurn: number; round: number }
  | { t: 'TURN_ENDED'; side: Side; seq: number }
  | { t: 'ROUND_ENDED'; round: number }
  | {
      t: 'PIECE_MOVED';
      board: number;
      pid: number;
      from: number;
      to: number;
      type: PieceType;
      ctrl: Controller;
      capture?: boolean;
      castle?: boolean;
      ep?: boolean;
      extra?: boolean;
      free?: string;
      /** A No Limits dash (M10): every square it ran across, in order (the last is `to`). */
      path?: number[];
    }
  | { t: 'PIECE_CAPTURED'; board: number; pid: number; sq: number; type: PieceType; color: Side; by: number }
  | {
      t: 'PIECE_DESTROYED';
      board: number;
      pid: number;
      sq: number;
      type: PieceType;
      color: Side;
      cause: string;
      src?: string;
    }
  | { t: 'PIECE_SPAWNED'; board: number; pid: number; sq: number; type: PieceType; color: Side; src?: string }
  | {
      t: 'PIECE_TRANSFORMED';
      board: number;
      pid: number;
      sq: number;
      from: PieceType;
      to: PieceType;
      src?: string;
      promo?: boolean;
    }
  | { t: 'PIECE_PUSHED'; board: number; pid: number; from: number; to: number; src?: string }
  | { t: 'PIECE_TELEPORTED'; board: number; pid: number; from: number; to: number; src?: string }
  | { t: 'PIECE_SWAPPED'; board: number; a: number; b: number; aTo: number; bTo: number; src?: string }
  | { t: 'PIECE_BANISHED'; board: number; pid: number; sq: number; turns: number; src?: string }
  | { t: 'PIECE_RETURNED'; board: number; pid: number; sq: number; src?: string }
  | { t: 'PIECE_CONTROL'; board: number; pid: number; ctrl: Controller; src?: string }
  | { t: 'STATUS_ADDED'; pid: number; k: StatusKind; n: number; src?: string }
  | { t: 'STATUS_REMOVED'; pid: number; k: StatusKind; reason: string }
  | { t: 'PLAYER_STATUS'; side: Side; k: string; n: number; on: boolean; src?: string }
  | { t: 'ZONE_CREATED'; eid: number; k: string; board: number; sqs: number[]; owner: Side; src?: string }
  | { t: 'ZONE_TRIGGERED'; eid: number; k: string; sq?: number; pid?: number; src?: string }
  | { t: 'ZONE_CHANGED'; eid: number; k: string; sqs: number[] }
  | { t: 'ZONE_EXPIRED'; eid: number; k: string; src?: string }
  | { t: 'HAZARD_MOVED'; eid: number; k: string; from: number; to: number }
  | { t: 'CHECK'; side: Side }
  | { t: 'LAST_CHANCE'; side: Side; kind: 'mate' | 'stalemate' }
  | { t: 'LAST_CHANCE_CLEARED'; side: Side }
  | { t: 'GAME_OVER'; result: GameResult }
  | { t: 'NARRATION'; text: string; side?: Side }
  | {
      t: 'WHEEL_SPUN';
      side: Side;
      wheel: string;
      rarity: Rarity;
      wedge: number;
      card?: string;
      reroll?: boolean;
    }
  | { t: 'WHEEL_PENDING'; side: Side; card?: string; rarity: Rarity }
  | { t: 'CARD_GAINED'; side: Side; rarity: Rarity; iid?: number; card?: string; how: string }
  | { t: 'CARD_DISCARDED'; side: Side; rarity?: Rarity; iid?: number; card?: string; reason: string }
  | {
      t: 'CARD_PLAYED';
      side: Side;
      iid: number;
      card: string;
      rarity: Rarity;
      cls: CardClass;
      picks: Pick[];
      free?: boolean;
    }
  | { t: 'CARD_SET'; side: Side; iid?: number; card?: string; sq?: number; pid?: number; cls?: CardClass }
  | { t: 'CARD_REVEALED'; side: Side; iid: number; card: string; reason: string }
  | { t: 'CARD_CANCELLED'; side: Side; card: string; by: string; bySide: Side }
  | { t: 'CARD_FIZZLED'; side: Side; card: string; reason?: string }
  | { t: 'CARD_EXPIRED'; side: Side; iid?: number; card?: string }
  | { t: 'CARD_STOLEN'; from: Side; to: Side; iid?: number; card?: string }
  | { t: 'CARD_LOCKED'; side: Side; iid: number; turns: number }
  | { t: 'PRIMED'; side: Side; iid: number; card: string; n: number }
  | { t: 'PRIMED_ACTIVATED'; side: Side; iid: number; card: string }
  | { t: 'PRIMED_EXPIRED'; side: Side; iid: number; card: string }
  | { t: 'TRAP_SPRUNG'; side: Side; iid: number; card: string; sq?: number; pid?: number }
  | { t: 'REALM_ENTERED'; card: string; caster: Side; board: number; w: number; h: number; turns: number }
  | { t: 'REALM_TURN'; toMove: Side; casterTurnsLeft: number }
  | { t: 'REALM_ENDED'; card: string; caster: Side; reason: string }
  | { t: 'BOARD_ROTATED'; board: number }
  | { t: 'REDRAW'; side: Side; n: number }
  | { t: 'EXTRA_TURN'; side: Side }
  | { t: 'PROMPT'; side: Side; k: string }
  | { t: 'DRAW_OFFERED'; side: Side }
  | { t: 'DRAW_DECLINED'; side: Side }
  | { t: 'REVEAL'; to: Side; what: 'hand' | 'faceDown'; data?: Json }
  | { t: 'FX'; key: string; board: number; sqs?: number[]; pid?: number; side?: Side; data?: Json };

export interface Emitted {
  ev: GameEvent;
  /** Only this side receives `ev`. */
  only?: Side;
  /** What the other side receives instead (omitted = nothing). */
  other?: GameEvent;
}

export class EventLog {
  readonly list: Emitted[] = [];
  emit(ev: GameEvent): void {
    this.list.push({ ev });
  }
  emitPrivate(only: Side, ev: GameEvent, other?: GameEvent): void {
    this.list.push(other ? { ev, only, other } : { ev, only });
  }
}

export type PromoChoice = PromoType;
