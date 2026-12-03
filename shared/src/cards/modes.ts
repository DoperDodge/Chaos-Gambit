import type { GameConfig } from '../engine/types.js';

/**
 * Mythic wheel weight per mode (out of ~100): about one Mythic per player every 15 games, measured
 * with the simulator's average spins per game (`npm run sim`, DECISIONS M9).
 */
export const MYTHIC_WEIGHT = { normal: 0.26, chaos: 0.15, blitz: 0.15 } as const;

/** Normal mode (§2). Every other mode is a patch on top of this object. */
export const BASE_CONFIG: GameConfig = {
  mode: 'normal',
  cards: true,
  wheelEvery: 2,
  slots: 3,
  wheelWeights: { common: 50, rare: 30, epic: 15, legendary: 5, mythic: MYTHIC_WEIGHT.normal },
  pityAfter: 5,
  redrawEvery: 20,
  cardsPerTurn: 1,
  faceDownMax: 2,
  counterExpiryTurns: 10,
  noProgressPlies: 100,
  publicRarity: true,
  disableLegendary: false,
  disableMythic: false,
  timer: 0,
};

export type ModeId = 'normal' | 'chaos' | 'blitz' | 'pure';
export const MODE_IDS = ['normal', 'chaos', 'blitz', 'pure'] as const satisfies readonly ModeId[];

export interface ModeInfo {
  id: ModeId;
  name: string;
  blurb: string;
  patch: Partial<GameConfig>;
  /** Settings the mode itself defines: lobby options can't change them (Blitz's 30 s clock). */
  fixed?: Partial<GameConfig>;
}

/** Add modes here without touching the engine (§2 #19). */
export const MODES: readonly ModeInfo[] = [
  {
    id: 'normal',
    name: 'Normal',
    blurb: 'A card from the wheel every second turn. Three slots, one card per turn.',
    patch: {},
  },
  {
    id: 'chaos',
    name: 'Chaos',
    blurb: 'The wheel spins every turn, Legendaries are more common and you hold four cards.',
    patch: {
      mode: 'chaos',
      wheelEvery: 1,
      slots: 4,
      wheelWeights: { common: 50, rare: 30, epic: 15, legendary: 8, mythic: MYTHIC_WEIGHT.chaos },
    },
  },
  {
    id: 'blitz',
    name: 'Blitz',
    blurb: 'A card every turn but only two slots, and 30 seconds for every move.',
    patch: {
      mode: 'blitz',
      wheelEvery: 1,
      slots: 2,
      timer: 30,
      wheelWeights: { common: 50, rare: 30, epic: 15, legendary: 5, mythic: MYTHIC_WEIGHT.blitz },
    },
    fixed: { timer: 30 },
  },
  {
    id: 'pure',
    name: 'Pure',
    blurb: 'Plain chess. No wheel, no cards.',
    patch: { mode: 'pure', cards: false },
  },
];

export function makeConfig(mode: ModeId = 'normal', overrides: Partial<GameConfig> = {}): GameConfig {
  const info = MODES.find((m) => m.id === mode) ?? MODES[0]!;
  const cfg: GameConfig = {
    ...BASE_CONFIG,
    ...info.patch,
    ...overrides,
    ...info.fixed,
    wheelWeights: { ...BASE_CONFIG.wheelWeights, ...info.patch.wheelWeights, ...overrides.wheelWeights },
  };
  cfg.mode = overrides.mode ?? info.patch.mode ?? 'normal';
  return cfg;
}
