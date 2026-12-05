/**
 * Animation keys (§11). Every card renders a class x rarity template; these cards also get a
 * bespoke scene. The client's scene registry is typed `Record<BespokeKey, ...>`, so a missing
 * scene is a compile error.
 */
export const BESPOKE_KEYS = [
  'ambush',
  'bigBang',
  'cavalryClash',
  'chronoBubble',
  'coup',
  'divineRetribution',
  'divineSmite',
  'dragonsLair',
  'faustian',
  'flood',
  'fog',
  'hercules',
  'labyrinth',
  'meteor',
  'mobilization',
  'necromancy',
  'noMansLand',
  'orbitalLance',
  'oubliette',
  'parryTerry',
  'bounceBack',
  'noLimits',
  'phoenix',
  'possession',
  'reaper',
  'resurrection',
  'singularity',
  'stolenFate',
  'timeBomb',
  'timeRewind',
  'timeStop',
  'tornado',
  'underworldDuel',
  'warriorKing',
  'wheelOfGods',
  'wildfire',
  'worldSpin',
] as const;

export type BespokeKey = (typeof BESPOKE_KEYS)[number];

/** §11 "always bespoke": every Legendary and Mythic plus these signature Epics. */
export const SIGNATURE_EPICS: readonly string[] = [
  'ATK-E01', // Meteor Strike
  'STG-E02', // Wildfire
  'STG-E04', // Fog of War
  'STG-E07', // Singularity
  'RIT-E01', // Hercules
  'RIT-E02', // Phoenix Rite
  'ATK-E03', // Possession
  'TRP-E06', // Oubliette
  'TRP-E05', // Time Bomb
  'RLM-E01', // Cavalry Clash
  'RLM-E02', // Underworld Duel
];
