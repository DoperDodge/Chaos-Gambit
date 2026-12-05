/**
 * The last card each side played or had flipped face up, as it appeared on screen (the director
 * sets it when the card's beat starts). The opponent's panel shows theirs so it can be read again.
 */
import { create } from 'zustand';
import type { Side } from '@cg/shared';

export const useLastPlayed = create<{ cards: [string | null, string | null] }>(() => ({
  cards: [null, null],
}));

export function noteCardShown(side: Side, card: string): void {
  useLastPlayed.setState((s) => {
    const cards: [string | null, string | null] = [s.cards[0], s.cards[1]];
    cards[side] = card;
    return { cards };
  });
}

export function resetLastPlayed(): void {
  useLastPlayed.setState({ cards: [null, null] });
}
