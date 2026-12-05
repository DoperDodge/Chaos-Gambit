/**
 * Bot difficulty levels (M9). Strength comes from how deep the bot looks, how much noise it adds
 * to its choices and how carefully it weighs cards. Elo figures are rough guides measured against
 * a reference engine in plain chess (DECISIONS M9); cards make any game swingier.
 */
export type BotLevelId = 'beginner' | 'casual' | 'club' | 'expert' | 'master' | 'grandmaster';

export interface BotLevel {
  id: BotLevelId;
  name: string;
  /** Approximate plain-chess rating. */
  elo: number;
  blurb: string;
  /** Fixed-depth search that scores every root move (with `noise`), or a timed search. */
  depth: number;
  timeMs: number;
  scoreAll: boolean;
  /** Random +-centipawns added to each root move's score (fixed-depth levels). */
  noise: number;
  /** Chance to play a random legal move instead. */
  blunder: number;
  /** How cards are chosen: at random, or by playing each option out and searching. */
  cards: 'random' | 'search';
  /** Random levels: chance per turn to play a card at all. */
  cardRate: number;
  /** Search levels: nodes per card option and how many options are tried. */
  cardNodes: number;
  cardOptions: number;
  /** Random +-centipawns on each card option's value. */
  cardNoise: number;
}

export const BOT_LEVELS: readonly BotLevel[] = [
  {
    id: 'beginner',
    name: 'Beginner',
    elo: 600,
    blurb: 'Just learned how the pieces move. Leaves things hanging.',
    depth: 1,
    timeMs: 0,
    scoreAll: true,
    noise: 260,
    blunder: 0.25,
    cards: 'random',
    cardRate: 0.35,
    cardNodes: 0,
    cardOptions: 0,
    cardNoise: 0,
  },
  {
    id: 'casual',
    name: 'Casual',
    elo: 1000,
    blurb: 'Sees simple captures, misses most tactics.',
    depth: 2,
    timeMs: 0,
    scoreAll: true,
    noise: 110,
    blunder: 0.08,
    cards: 'search',
    cardRate: 0,
    cardNodes: 150,
    cardOptions: 10,
    cardNoise: 90,
  },
  {
    id: 'club',
    name: 'Club',
    elo: 1400,
    blurb: 'A solid club player who plays cards sensibly.',
    depth: 3,
    timeMs: 0,
    scoreAll: true,
    noise: 45,
    blunder: 0.02,
    cards: 'search',
    cardRate: 0,
    cardNodes: 600,
    cardOptions: 16,
    cardNoise: 40,
  },
  {
    id: 'expert',
    name: 'Expert',
    elo: 1800,
    blurb: 'Tactically sharp, punishes loose pieces.',
    depth: 4,
    timeMs: 0,
    scoreAll: true,
    noise: 18,
    blunder: 0,
    cards: 'search',
    cardRate: 0,
    cardNodes: 1500,
    cardOptions: 24,
    cardNoise: 15,
  },
  {
    id: 'master',
    name: 'Master',
    elo: 2200,
    blurb: 'Deep calculation and accurate card timing.',
    depth: 64,
    timeMs: 1200,
    scoreAll: false,
    noise: 0,
    blunder: 0,
    cards: 'search',
    cardRate: 0,
    cardNodes: 3500,
    cardOptions: 32,
    cardNoise: 0,
  },
  {
    id: 'grandmaster',
    name: 'Grandmaster',
    elo: 2500,
    blurb: 'Full strength: searches every line it can in a few seconds.',
    depth: 64,
    timeMs: 3200,
    scoreAll: false,
    noise: 0,
    blunder: 0,
    cards: 'search',
    cardRate: 0,
    cardNodes: 8000,
    cardOptions: 48,
    cardNoise: 0,
  },
];

export const botLevel = (id: string): BotLevel => BOT_LEVELS.find((l) => l.id === id) ?? BOT_LEVELS[2]!;
