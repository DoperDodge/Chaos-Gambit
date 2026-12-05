/**
 * Behaviour registries keyed by the strings stored in state: effect kinds (zones, rule-worlds,
 * hazards, triggers), piece status kinds and player status kinds. Card modules register their
 * effect kinds at import time.
 */
import type { Ctx } from './registry.js';
import { registerTerrain, type Rules } from './terrain.js';
import type {
  Effect,
  Move,
  Piece,
  PlayerStatus,
  PlayerStatusKind,
  Side,
  Status,
  StatusKind,
} from './types.js';

export interface EffectKind {
  k: string;
  name: string;
  icon: string;
  /** Square flag applied to every effect square (also feeds move generation). */
  flag?: number;
  flagFor?: (e: Effect) => number;
  rule?: (e: Effect, rules: Rules, n: number) => void;
  /** Rendered as a token on its square (Reaper, Tornado, Meteor marker...). */
  token?: boolean;
  /** Pieces on its squares can't be targeted by Attack cards (Smoke Bomb). */
  blocksAttackTargeting?: boolean;
  /** A piece ended a chess move on one of the effect's squares (main board). */
  onLand?(ctx: Ctx, e: Effect, p: Piece, m: Move): void;
  /** A chess capture happened on one of its squares. */
  onCapture?(ctx: Ctx, e: Effect, capturer: Piece | null, victim: Piece, sq: number): void;
  /** End of `side`'s turn, before durations tick. */
  onTurnEnd?(ctx: Ctx, e: Effect, side: Side): void;
  /** Start of `side`'s turn. */
  onTurnStart?(ctx: Ctx, e: Effect, side: Side): void;
  /** Round boundary, before 'round' durations tick. */
  onRound?(ctx: Ctx, e: Effect): void;
  /** When it expires (or is purged). */
  onExpire?(ctx: Ctx, e: Effect): void;
  /** Negative for the side that doesn't own it (Purge removes enemy-created effects). */
  hostile?: boolean;
}

export const EFFECT_KINDS: Record<string, EffectKind | undefined> = Object.create(null) as Record<
  string,
  EffectKind | undefined
>;

export function registerEffectKind(def: EffectKind): void {
  EFFECT_KINDS[def.k] = def;
  if (def.flag || def.flagFor || def.rule) {
    registerTerrain(def.k, {
      ...(def.flag !== undefined ? { flag: def.flag } : {}),
      ...(def.flagFor ? { flagFor: def.flagFor } : {}),
      ...(def.rule ? { rule: def.rule } : {}),
    });
  }
}

export interface StatusKindDef {
  k: StatusKind;
  name: string;
  icon: string;
  /** Negative statuses are blocked by Resolve and removed by Clean Slate. */
  negative: boolean;
  onExpire?(ctx: Ctx, p: Piece, st: Status): void;
}

export const STATUS_KINDS: Record<string, StatusKindDef | undefined> = Object.create(null) as Record<
  string,
  StatusKindDef | undefined
>;

export function registerStatusKind(def: StatusKindDef): void {
  STATUS_KINDS[def.k] = def;
}

export interface PlayerStatusDef {
  k: PlayerStatusKind;
  name: string;
  icon: string;
  negative: boolean;
  onExpire?(ctx: Ctx, side: Side, st: PlayerStatus): void;
}

export const PLAYER_STATUS_KINDS: Record<string, PlayerStatusDef | undefined> = Object.create(null) as Record<
  string,
  PlayerStatusDef | undefined
>;

export function registerPlayerStatusKind(def: PlayerStatusDef): void {
  PLAYER_STATUS_KINDS[def.k] = def;
}

/** Does a thing with this tick unit count down at the end of `side`'s turn? */
export function ticksOnTurnEnd(tick: string, owner: Side | 2, mover: Side | 2, side: Side): boolean {
  switch (tick) {
    case 'po':
      return mover === side;
    case 'own':
      return owner === side;
    case 'enemy':
      return owner !== side;
    default:
      return false;
  }
}
