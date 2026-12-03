import type { CardClass, Rarity } from '../engine/types.js';

/** Display names live here: renaming a class is a one-file change (§2 #14). */
export const CLASS_META: Record<CardClass, { name: string; glyph: string; fantasy: string; color: string }> =
  {
    stage: { name: 'Stage', glyph: '⛰', fantasy: 'Terrain and zones', color: '#22c55e' },
    trap: { name: 'Trap', glyph: '⚙', fantasy: 'Ambushes on the board', color: '#ef4444' },
    attack: { name: 'Attack', glyph: '⚔', fantasy: 'Direct action against enemy pieces', color: '#f97316' },
    effect: { name: 'Effect', glyph: '✧', fantasy: 'Buffs, utility, card economy', color: '#38bdf8' },
    counter: { name: 'Counter', glyph: '⛨', fantasy: 'Answers to cards', color: '#94a3b8' },
    ritual: { name: 'Ritual', glyph: '☥', fantasy: 'Pay a price for power', color: '#e11d48' },
    realm: { name: 'Realm', glyph: '◈', fantasy: 'Sub-boards and rule-worlds', color: '#8b5cf6' },
    chaos: { name: 'Chaos', glyph: '⚄', fantasy: 'Dice, gambles, wild randomness', color: '#eab308' },
  };

/** Rarity is never colour alone: each has a shape (§10.5). */
export const RARITY_META: Record<Rarity, { name: string; shape: string; color: string; rank: number }> = {
  common: { name: 'Common', shape: '⬤', color: '#9AA3AF', rank: 0 },
  rare: { name: 'Rare', shape: '◆', color: '#3B82F6', rank: 1 },
  epic: { name: 'Epic', shape: '✦', color: '#A855F7', rank: 2 },
  legendary: { name: 'Legendary', shape: '★', color: '#F59E0B', rank: 3 },
  // M9: about one pull every 15 games; prismatic frame and its own animations on the client.
  mythic: { name: 'Mythic', shape: '✺', color: '#FF4FD8', rank: 4 },
};

export const rarityRank = (r: Rarity): number => RARITY_META[r].rank;
export const RARITY_BY_RANK: readonly Rarity[] = ['common', 'rare', 'epic', 'legendary', 'mythic'];
