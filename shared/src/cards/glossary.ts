/** Keyword glossary (§8.4): exact meanings shown in tooltips, card sheets and the Codex. */
export const GLOSSARY: { term: string; rule: string }[] = [
  { term: 'Piece', rule: 'Any non-king piece unless the text says King.' },
  { term: 'Adjacent', rule: 'The 8 neighbouring squares. Area W×H = an axis-aligned rectangle.' },
  {
    term: 'Destroy',
    rule: "Remove from the board; it goes to its owner's captured list (revivable). Sacrifice = destroy your own piece as a cost (ignores Shield, never refunded).",
  },
  {
    term: 'Frozen',
    rule: "Can't move or capture for its owner's next N turns. Still blocks and can be captured.",
  },
  {
    term: 'Shielded',
    rule: "Can't be captured, destroyed by an instant card effect, or targeted by enemy Attack cards. Timers ignore Shield: Doomed, Fuse and zone occupancy kills still apply.",
  },
  {
    term: 'Hasted',
    rule: 'After moving, may make one more non-capturing move with the same piece (once per turn).',
  },
  {
    term: 'Ghost',
    rule: "Moves through other pieces (still can't land on friendly pieces; captures as normal). Knights unaffected.",
  },
  {
    term: 'Marked',
    rule: "Flag, default 6 turns. Marked pieces can't be Shielded or Cloaked. Other cards read it.",
  },
  {
    term: 'Doomed',
    rule: "Destroyed at the end of its owner's Nth turn unless it captures first (capturing clears it). Ignores Shield.",
  },
  { term: 'Slowed', rule: 'Sliders (rook/bishop/queen) move at most 1 square.' },
  { term: 'Disarmed', rule: "Can't capture." },
  { term: 'Silenced', rule: "Player can't play any cards. Jammed (class): can't play that class." },
  { term: 'Locked', rule: 'A held card is unplayable for N turns.' },
  { term: 'Hole', rule: 'No piece may end a move there; sliders may pass over.' },
  { term: 'Wall', rule: 'Impassable and unlandable; knights jump over it.' },
  { term: 'Rubble', rule: "Sliders can't enter or pass; other pieces can." },
  { term: 'Burning', rule: "Can't be entered; a non-king piece on a square when it ignites is destroyed." },
  {
    term: 'Controlled',
    rule: "Moves for its controller (with the controller's pawn direction) until the effect ends, then reverts.",
  },
  {
    term: 'Banished',
    rule: 'Off-board storage; returns to its square (or the nearest empty one) when the timer ends.',
  },
  { term: 'Decoy', rule: 'A real pawn that never promotes and expires.' },
  { term: 'Fuse', rule: 'A visible countdown attached to a piece.' },
  { term: 'Telegraphed', rule: 'A pending effect visible to both players.' },
  { term: 'Random', rule: 'Always the seeded server RNG.' },
  { term: 'Roll the wheel', rule: 'Run a normal wheel spin immediately (full-hand rules apply).' },
  { term: 'Free', rule: "Doesn't use your chess move or your card play for the turn." },
  {
    term: 'Set',
    rule: 'Placed face-down: the opponent sees only a token. Max 2 face-down cards each; Counters expire after 10 of your turns.',
  },
  {
    term: 'Turns',
    rule: "Durations count the effect owner's turns and never the turn in progress. Frozen-style statuses count the piece owner's turns. Rounds end after Black's turn.",
  },
];
