import type { GameConfig } from '../engine/types.js';

/** Normal mode (§2). Every other mode is a patch on top of this object. */
export const BASE_CONFIG: GameConfig = {
  mode: 'normal',
  cards: true,
  wheelEvery: 2,
  slots: 3,
  wheelWeights: { common: 50, rare: 30, epic: 15, legendary: 5 },
  pityAfter: 5,
  redrawEvery: 20,
  cardsPerTurn: 1,
  faceDownMax: 2,
  counterExpiryTurns: 10,
  noProgressPlies: 100,
  publicRarity: true,
  disableLegendary: false,
  timer: 0,
};

export type ModeId = 'normal' | 'chaos' | 'pure';

export interface ModeInfo {
  id: ModeId;
  name: string;
  blurb: string;
  patch: Partial<GameConfig>;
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
    blurb: 'The wheel spins every turn and Legendaries are more common.',
    patch: { mode: 'chaos', wheelEvery: 1, wheelWeights: { common: 50, rare: 30, epic: 15, legendary: 8 } },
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
    wheelWeights: { ...BASE_CONFIG.wheelWeights, ...info.patch.wheelWeights, ...overrides.wheelWeights },
  };
  cfg.mode = overrides.mode ?? info.patch.mode ?? 'normal';
  return cfg;
}
