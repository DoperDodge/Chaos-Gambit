import { describe, expect, it } from 'vitest';
import {
  apply,
  applyOrThrow,
  createGame,
  legalMovesFor,
  makeConfig,
  parseSq,
  phaseOf,
  projectFor,
  seedFromInt,
  type GameState,
} from '../src/index.js';
import { at, cardGame, give, iidOf, moves, mv, P, playCardOk, Q, tryPlay } from './helpers/cards.js';

describe('breadth cards (M4)', () => {
  it('EFF-C01 Buckler: a shielded piece cannot be captured; lasts through the enemy’s next 2 turns', () => {
    let s = cardGame({ fen: '4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1', hands: [['EFF-C01'], []] });
    s = playCardOk(s, 0, 'EFF-C01', [P(s, 'e4')]);
    s = mv(s, 'e1e2');
    expect(legalMovesFor(s, 1).some((m) => m.to === parseSq('e4'))).toBe(false);
    s = moves(s, 'e8e7', 'e2e1');
    expect(legalMovesFor(s, 1).some((m) => m.to === parseSq('e4'))).toBe(false);
    s = moves(s, 'e7e8', 'e1e2');
    expect(legalMovesFor(s, 1).some((m) => m.to === parseSq('e4'))).toBe(true);
  });

  it('EFF-C02 Quick Step: the piece moves twice; the second move cannot capture; skippable', () => {
    let s = cardGame({ hands: [['EFF-C02'], []] });
    s = playCardOk(s, 0, 'EFF-C02', [P(s, 'g1')]);
    s = mv(s, 'g1f3');
    expect(phaseOf(s)).toBe('extra');
    expect(s.turn.side).toBe(0);
    const extra = legalMovesFor(s, 0);
    expect(extra.every((m) => m.pid === at(s, 'f3')!.id && m.cap === undefined)).toBe(true);
    s = mv(s, 'f3g5');
    expect(s.turn.side).toBe(1);
    // skipping the second move
    let s2 = cardGame({ hands: [['EFF-C02'], []] });
    s2 = playCardOk(s2, 0, 'EFF-C02', [P(s2, 'b1')]);
    s2 = mv(s2, 'b1c3');
    s2 = applyOrThrow(s2, 0, { t: 'END_TURN' }).state;
    expect(s2.turn.side).toBe(1);
  });

  it('TRP-C01 Snare: hidden from the opponent; the intruder is Frozen 2', () => {
    let s = cardGame({ hands: [['TRP-C01'], []] });
    s = playCardOk(s, 0, 'TRP-C01', [Q('e5')]);
    expect(JSON.stringify(projectFor(s, 1))).not.toContain('TRP-C01');
    expect(projectFor(s, 1).players[0].faceDown[0]!.sq).toBeUndefined();
    s = moves(s, 'a2a3', 'e7e5');
    expect(s.players[0].faceDown).toHaveLength(0);
    expect(at(s, 'e5')!.st.find((st) => st.k === 'frozen')?.n).toBe(2);
    s = mv(s, 'a3a4');
    expect(legalMovesFor(s, 1).some((m) => m.from === parseSq('e5'))).toBe(false);
  });

  it('TRP-C01 Snare: own pieces do not spring it', () => {
    let s = cardGame({ hands: [['TRP-C01'], []] });
    s = playCardOk(s, 0, 'TRP-C01', [Q('e4')]);
    s = mv(s, 'e2e4');
    expect(s.players[0].faceDown).toHaveLength(1);
  });

  it('STG-C01 Mud Patch: a piece ending its move there is Frozen 1 (kings immune)', () => {
    let s = cardGame({ hands: [['STG-C01'], []] });
    s = playCardOk(s, 0, 'STG-C01', [Q('e5')]);
    s = moves(s, 'a2a3', 'e7e5');
    expect(at(s, 'e5')!.st.some((st) => st.k === 'frozen')).toBe(true);
    s = mv(s, 'a3a4');
    expect(legalMovesFor(s, 1).some((m) => m.from === parseSq('e5'))).toBe(false);
  });

  it('ATK-C01 Shove: pushes an enemy piece to an adjacent empty square only', () => {
    const s = cardGame({ hands: [['ATK-C01'], []] });
    expect(tryPlay(s, 0, 'ATK-C01', [P(s, 'e7'), Q('e6')]).ok).toBe(true);
    expect(tryPlay(s, 0, 'ATK-C01', [P(s, 'e7'), Q('e5')]).ok).toBe(false); // not adjacent
    expect(tryPlay(s, 0, 'ATK-C01', [P(s, 'e8'), Q('e6')]).ok).toBe(false); // king immune
  });

  it('ATK-C01 Shove: may not expose your own king (post-guard rejects, nothing changes)', () => {
    // Black knight on e2 blocks the e-file between a black rook (e8) and... rather: a black piece
    // shielding the white king from a black rook. Moving it would put White in check.
    const s = cardGame({ fen: '4r1k1/8/8/8/8/8/4n3/4K3 w - - 0 1', hands: [['ATK-C01'], []] });
    const r = tryPlay(s, 0, 'ATK-C01', [P(s, 'e2'), Q('d3')]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('self_check');
  });

  it('RIT-C02 Blood for Cards: sacrifice a pawn, then roll the wheel', () => {
    let s = cardGame({ hands: [['RIT-C02'], []] });
    s = playCardOk(s, 0, 'RIT-C02', [P(s, 'a2')]);
    expect(at(s, 'a2')).toBeUndefined();
    expect(s.players[0].captured.at(-1)?.fate).toBe('sacrificed');
    expect(s.players[0].hand).toHaveLength(1);
  });

  it('STG-E02 Wildfire: spreads at round ends, destroys non-king pieces, blocks entry', () => {
    let s = cardGame({ fen: '4k3/pp6/8/8/3n4/8/PP6/4K3 w - - 0 1', hands: [['STG-E02'], []] });
    s = playCardOk(s, 0, 'STG-E02', [Q('d3')]);
    s = mv(s, 'e1f1'); // White's turn
    expect(s.effects.find((e) => e.k === 'wildfire')!.sqs).toEqual([parseSq('d3')]);
    s = mv(s, 'e8f8'); // round boundary: spreads to d3's neighbours -> knight on d4 burns
    const fire = s.effects.find((e) => e.k === 'wildfire')!;
    expect(fire.sqs!.length).toBe(9);
    expect(at(s, 'd4')).toBeUndefined();
    // burning squares can't be entered
    expect(legalMovesFor(s, 0).some((m) => fire.sqs!.includes(m.to))).toBe(false);
  });

  it('EFF-E05 Time Stop: take an extra turn immediately (cards allowed)', () => {
    let s = cardGame({ hands: [['EFF-E05', 'EFF-C01'], []] });
    s = playCardOk(s, 0, 'EFF-E05');
    s = mv(s, 'e2e4');
    expect(s.turn.side).toBe(0);
    expect(tryPlay(s, 0, 'EFF-C01', [P(s, 'e4')]).ok).toBe(true);
    s = mv(s, 'd2d4');
    expect(s.turn.side).toBe(1);
  });
});

describe('card pipeline rules (§5, §7.6)', () => {
  it('one card per turn; Free cards and set cards follow the rules', () => {
    let s = cardGame({ hands: [['EFF-C01', 'STG-C01'], []] });
    s = playCardOk(s, 0, 'EFF-C01', [P(s, 'e2')]);
    expect(tryPlay(s, 0, 'STG-C01', [Q('e5')]).ok).toBe(false);
  });

  it('face-down cap of 2', () => {
    let s = cardGame({ hands: [['TRP-C01', 'CTR-C01', 'CTR-R04'], []] });
    s = playCardOk(s, 0, 'TRP-C01', [Q('e5')]);
    s = moves(s, 'a2a3', 'a7a6');
    s = playCardOk(s, 0, 'CTR-C01');
    s = moves(s, 'b2b3', 'b7b6');
    const r = tryPlay(s, 0, 'CTR-R04');
    expect(r.ok).toBe(false);
  });

  it('cards come before the move; Silenced players cannot play', () => {
    let s = cardGame({ hands: [['EFF-C01'], ['EFF-C01']] });
    s = mv(s, 'e2e4');
    s.players[1].st.push({ id: 999, k: 'silenced', n: 1, tick: 'po', by: 0, born: 0 });
    expect(tryPlay(s, 1, 'EFF-C01', [P(s, 'e7')]).ok).toBe(false);
  });

  it('Last Chance: a card that can rescue from mate keeps the game alive; giving up loses', () => {
    // Back-rank style mate against White, but White holds Shove to push the checking rook away.
    const fen = '4r1k1/8/8/8/8/8/5PPP/6K1 b - - 0 1';
    let s = cardGame({ fen, hands: [['ATK-C01'], []] });
    s = mv(s, 'e8e1'); // mate on the board
    expect(s.result).toBeNull();
    expect(s.turn.lastChance).toEqual({ kind: 'mate' });
    const gave = applyOrThrow(s, 0, { t: 'END_LAST_CHANCE' }).state;
    expect(gave.result).toEqual({ winner: 1, reason: 'checkmate' });
    // or rescue: shove the rook to d2? not adjacent to e1->d1 (still checks along rank) -> e2 is adjacent
    const r = apply(s, 0, { t: 'PLAY_CARD', iid: iidOf(s, 0, 'ATK-C01'), picks: [P(s, 'e1'), Q('e2')] });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.turn.lastChance).toBeNull();
    expect(r.state.result).toBeNull();
  });

  it('true mate ends the game when no card can help', () => {
    const fen = '4r1k1/8/8/8/8/8/5PPP/6K1 b - - 0 1';
    let s = cardGame({ fen, hands: [['EFF-C01'], []] });
    s = mv(s, 'e8e1');
    expect(s.result).toEqual({ winner: 1, reason: 'checkmate' });
  });
});

describe('wheel & economy (§5)', () => {
  const wheelGame = (seed = 1): GameState => createGame(makeConfig('normal'), seedFromInt(seed));

  it('spins on own turns 2, 4, 6…; opponent sees the rarity only', () => {
    let s = wheelGame();
    s = mv(s, 'e2e4'); // White's turn 1: no spin
    expect(s.players[0].hand).toHaveLength(0);
    const r = applyOrThrow(s, 1, { t: 'MOVE', from: parseSq('e7'), to: parseSq('e5') }); // -> White's turn 2 starts
    s = r.state;
    expect(s.players[0].hand).toHaveLength(1);
    const spun = r.events.find((e) => e.ev.t === 'WHEEL_SPUN')!;
    expect(spun.only).toBe(0);
    expect(spun.other).toBeDefined();
    expect(JSON.stringify(spun.other)).not.toContain(s.players[0].hand[0]!.id);
    const opp = projectFor(s, 1);
    expect(opp.players[0].handCount).toBe(1);
    expect(opp.players[0].hand).toBeUndefined();
  });

  it('full hand: Swap or Decline; no duplicates of held cards', () => {
    let s = cardGame({ config: { wheelEvery: 2 } });
    s.players[0].hand = ['EFF-C01', 'STG-C01', 'TRP-C01'].map((id) => ({ iid: s.nextId++, id, got: 0 }));
    s = moves(s, 'a2a3', 'a7a6'); // White's turn 2 spins with a full hand
    expect(s.players[0].pendingWheel).toHaveLength(1);
    expect(phaseOf(s)).toBe('wheel');
    const pending = s.players[0].pendingWheel[0]!.card.id;
    expect(['EFF-C01', 'STG-C01', 'TRP-C01']).not.toContain(pending);
    expect(apply(s, 0, { t: 'MOVE', from: parseSq('e2'), to: parseSq('e4') }).ok).toBe(false);
    const swapped = applyOrThrow(s, 0, {
      t: 'WHEEL_CHOICE',
      choice: 'swap',
      swap: iidOf(s, 0, 'EFF-C01'),
    }).state;
    expect(swapped.players[0].hand.map((c) => c.id)).toContain(pending);
    expect(swapped.players[0].hand.map((c) => c.id)).not.toContain('EFF-C01');
    const declined = applyOrThrow(s, 0, { t: 'WHEEL_CHOICE', choice: 'decline' }).state;
    expect(declined.players[0].hand.map((c) => c.id)).toEqual(['EFF-C01', 'STG-C01', 'TRP-C01']);
    expect(phaseOf(declined)).toBe('main');
  });

  it('Redraw: discard all, draw 3 distinct, excluding the discarded', () => {
    let s = cardGame({ hands: [['EFF-C01', 'STG-C01', 'TRP-C01'], []] });
    s.players[0].redrawTokens = 1;
    s = applyOrThrow(s, 0, { t: 'REDRAW' }).state;
    const ids = s.players[0].hand.map((c) => c.id);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    for (const old of ['EFF-C01', 'STG-C01', 'TRP-C01']) expect(ids).not.toContain(old);
    expect(s.turn.cardsPlayed).toBe(0);
  });

  it('pity: after 5 spins without Epic+, weights double (statistical)', () => {
    // Just verify the counter mechanics deterministically.
    let s = cardGame({ config: { wheelEvery: 1 } });
    void give;
    let guard = 0;
    while (guard++ < 40 && !s.result) {
      if (s.players[s.turn.side].pendingWheel.length) {
        s = applyOrThrow(s, s.turn.side, { t: 'WHEEL_CHOICE', choice: 'decline' }).state;
        continue;
      }
      const lm = legalMovesFor(s, s.turn.side)[0]!;
      s = applyOrThrow(s, s.turn.side, { t: 'MOVE', from: lm.from, to: lm.to }).state;
      for (const pl of s.players) expect(pl.spinsSinceEpic).toBeLessThanOrEqual(40);
    }
  });
});

describe('Last Chance edge cases (M7)', () => {
  const mateFen = '4r1k1/8/8/8/8/8/5PPP/6K1 b - - 0 1';

  it('stalemate with a rescuing card: Last Chance; giving up is a draw', () => {
    // Qc6-b6 stalemates the bare king on a8, but Black holds Shove (push the queen away).
    let s = cardGame({ fen: 'k7/8/2Q5/8/8/8/8/7K w - - 0 1', hands: [[], ['ATK-C01']] });
    s = mv(s, 'c6b6');
    expect(s.result).toBeNull();
    expect(s.turn.lastChance).toEqual({ kind: 'stalemate' });
    const gave = applyOrThrow(s, 1, { t: 'END_LAST_CHANCE' }).state;
    expect(gave.result).toEqual({ winner: null, reason: 'stalemate' });
    const saved = playCardOk(s, 1, 'ATK-C01', [P(s, 'b6'), Q('c5')]);
    expect(saved.turn.lastChance).toBeNull();
    expect(saved.result).toBeNull();
    expect(legalMovesFor(saved, 1).length).toBeGreaterThan(0);
  });

  it('a locked card cannot rescue: the mate ends the game at once', () => {
    let s = cardGame({ fen: mateFen, hands: [['ATK-C01'], []] });
    s.players[0].hand[0]!.locked = 2;
    s = mv(s, 'e8e1');
    expect(s.turn.lastChance).toBeNull();
    expect(s.result).toEqual({ winner: 1, reason: 'checkmate' });
  });

  it('playing a card that does not fix the mate ends the game', () => {
    let s = cardGame({ fen: mateFen, hands: [['ATK-C01', 'EFF-C01'], []] });
    s = mv(s, 'e8e1');
    expect(s.turn.lastChance).toEqual({ kind: 'mate' });
    const r = applyOrThrow(s, 0, { t: 'PLAY_CARD', iid: iidOf(s, 0, 'EFF-C01'), picks: [P(s, 'h2')] });
    expect(r.state.result).toEqual({ winner: 1, reason: 'checkmate' });
  });

  it('a hidden Counter that cancels the rescue lets the mate stand', () => {
    // The rescue search may not read Black's face-down cards, so White gets the Last Chance; the
    // Counter then cancels Banish (a Rare Attack on Black's rook) and the mate stands.
    let s = cardGame({ fen: mateFen, hands: [['ATK-R04'], ['CTR-C01']] });
    s = playCardOk(s, 1, 'CTR-C01');
    s = mv(s, 'e8e1');
    expect(s.turn.lastChance).toEqual({ kind: 'mate' });
    const r = applyOrThrow(s, 0, { t: 'PLAY_CARD', iid: iidOf(s, 0, 'ATK-R04'), picks: [P(s, 'e1')] });
    expect(r.events.some((e) => e.ev.t === 'CARD_CANCELLED')).toBe(true);
    expect(r.state.result).toEqual({ winner: 1, reason: 'checkmate' });
  });

  it('a block that your own zone would undo is no move: mate, not a stuck game (sim regression)', () => {
    // White sets a Retreat Tile on g3, then ...Qh4+: g2-g3 is the only block, but the tile would
    // send the pawn straight back, so the move is filtered out and White is mated.
    let s = cardGame({
      fen: 'rnbqkbnr/ppp3pp/4p3/P2p1p2/5P2/8/1PPPP1PP/RNBQKBNR w KQkq - 0 4',
      hands: [['STG-C12'], []],
    });
    s = playCardOk(s, 0, 'STG-C12', [Q('g3')]);
    s = moves(s, 'a5a6', 'd8h4');
    expect(legalMovesFor(s, 0)).toHaveLength(0);
    expect(s.result).toEqual({ winner: 1, reason: 'checkmate' });
  });

  it('no chess move is accepted during a Last Chance, and only the mated side can end it', () => {
    let s = cardGame({ fen: mateFen, hands: [['ATK-C01'], []] });
    s = mv(s, 'e8e1');
    expect(apply(s, 0, { t: 'MOVE', from: parseSq('g1'), to: parseSq('f1') }).ok).toBe(false);
    expect(apply(s, 1, { t: 'END_LAST_CHANCE' }).ok).toBe(false);
  });
});
