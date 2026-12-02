/**
 * Square flags and global rule flags derived from active effects. Effects never store functions;
 * their kind string is looked up in EFFECT_TERRAIN / EFFECT_RULES (filled by `effects.ts`).
 */
import type { Effect } from './types.js';

export const TF = {
  /** Impassable and unlandable; knights jump over. */
  WALL: 1,
  /** No piece may end a move there; sliders may pass over. */
  HOLE: 2,
  /** Sliders can't enter or pass; other pieces can. */
  RUBBLE: 4,
  /** Can't be entered. */
  BURN: 8,
  /** Sliders can't enter or pass; starting on it caps movement at 1 (knights unaffected). */
  FLOOD: 16,
  /** Starting inside caps movement at 1 (knights unaffected). */
  QUAG: 32,
  /** A piece starting its move here can't capture. */
  SLIME: 64,
  /** Sanctuary: White's / Black's pieces here can't be captured by pawns. */
  SANCT0: 128,
  SANCT1: 256,
  /** Rally Ground: White's / Black's pawns here may advance two squares once. */
  RALLY0: 512,
  RALLY1: 1024,
} as const;

/** Flags that stop a sliding piece from entering or passing a square. */
export const SLIDER_BLOCK = TF.WALL | TF.BURN | TF.RUBBLE | TF.FLOOD;
/** Flags that stop any piece from ending a move on a square. */
export const NO_LAND = TF.WALL | TF.BURN | TF.HOLE;
/** Flags that stop a non-slider from entering a square. */
export const STEP_BLOCK = TF.WALL | TF.BURN;

export interface Rules {
  ceasefire: boolean;
  eclipse: boolean;
  /** Great Divide: nothing but knights crosses between files d and e. */
  divide: boolean;
  reverseGravity: boolean;
  /** Iron Curtain owned by side i protects side i's first two ranks. */
  ironCurtain: [boolean, boolean];
  /** Phalanx owned by side i. */
  phalanx: [boolean, boolean];
  /** Per-square cage id (0 = none); null when no cage exists. */
  cage: Int32Array | null;
}

export function emptyRules(): Rules {
  return {
    ceasefire: false,
    eclipse: false,
    divide: false,
    reverseGravity: false,
    ironCurtain: [false, false],
    phalanx: [false, false],
    cage: null,
  };
}

export interface EffectTerrainDef {
  /** Flag applied to every square of the effect. */
  flag?: number;
  /** Dynamic flag (e.g. depends on owner). */
  flagFor?: (e: Effect) => number;
  /** Global rule flags. */
  rule?: (e: Effect, rules: Rules, boardSize: number) => void;
}

/** Filled by effect-kind registration (effects.ts / card defs). Lookup only, never iterated. */
export const EFFECT_TERRAIN: Record<string, EffectTerrainDef | undefined> = Object.create(null) as Record<
  string,
  EffectTerrainDef | undefined
>;

export function registerTerrain(kind: string, def: EffectTerrainDef): void {
  EFFECT_TERRAIN[kind] = def;
}
