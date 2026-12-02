/** Hand-written TRAP card tests (§12): core rule + edge case per card. Snare: also breadth. */
import { describe, expect, it } from 'vitest';
import {
  apply,
  applyOrThrow,
  getPlayerStatus,
  legalMovesFor,
  parseSq,
  phaseOf,
  projectFor,
  type GameState,
  type Side,
} from '../../src/index.js';
import {
  at,
  canMove,
  cardGame,
  eff,
  give,
  giveStatus,
  hasSt,
  iidOf,
  moves,
  mv,
  P,
  playCardOk,
  Q,
  respond,
  TY,
} from '../helpers/cards.js';

const set = (s: GameState, side: Side) => s.players[side].faceDown;
const KN = '4k3/7p/6n1/8/8/8/7P/4K3 w - - 0 1'; // black knight g6 can jump to e5

/** White sets `id` on e5 (+ a waiting move), Black then plays `blackMove`. */
function springOnE5(id: string, blackMove = 'e7e5', o: { fen?: string; hands1?: string[] } = {}) {
  let s = cardGame({ ...(o.fen ? { fen: o.fen } : {}), hands: [[id], o.hands1 ?? []] });
  s = playCardOk(s, 0, id, [Q('e5')]);
  s = mv(s, o.fen ? 'h2h3' : 'a2a3');
  return mv(s, blackMove);
}

describe('TRP-C01 Snare', () => {
  it('kings never spring traps; the trap stays hidden', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/4K3 w - - 0 1', hands: [['TRP-C01'], []] });
    s = playCardOk(s, 0, 'TRP-C01', [Q('e7')]);
    s = moves(s, 'h2h3', 'e8e7');
    expect(set(s, 0)).toHaveLength(1);
    expect(hasSt(s, 'e7', 'frozen')).toBe(false);
  });
});

describe('TRP-C02 Pitfall', () => {
  it('an enemy pawn landing there is destroyed', () => {
    const s = springOnE5('TRP-C02');
    expect(at(s, 'e5')).toBeUndefined();
    expect(set(s, 0)).toHaveLength(0);
  });
  it('other pieces pass harmlessly and the trap stays hidden', () => {
    const s = springOnE5('TRP-C02', 'g6e5', { fen: KN });
    expect(at(s, 'e5')?.type).toBe('N');
    expect(set(s, 0)).toHaveLength(1);
    expect(projectFor(s, 1).players[0].faceDown[0]!.id).toBeUndefined();
  });
});

describe('TRP-C03 Spring Trap', () => {
  it('the intruder bounces back to where it came from', () => {
    const s = springOnE5('TRP-C03', 'g6e5', { fen: KN });
    expect(at(s, 'g6')?.type).toBe('N');
    expect(at(s, 'e5')).toBeUndefined();
    expect(s.turn.side).toBe(0);
  });
  it('a capture the intruder made still stands', () => {
    let s = cardGame({ hands: [['TRP-C03'], []] });
    s = playCardOk(s, 0, 'TRP-C03', [Q('e4')]);
    s = moves(s, 'e2e4', 'd7d5', 'a2a3', 'd5e4');
    expect(at(s, 'd5')?.color).toBe(1);
    expect(at(s, 'e4')).toBeUndefined();
    expect(s.players[0].captured).toHaveLength(1);
  });
});

describe('TRP-C04 False Floor', () => {
  it('the intruder is pushed 2 squares toward its own back rank', () => {
    const s = springOnE5('TRP-C04');
    expect(at(s, 'e7')?.type).toBe('P');
    expect(at(s, 'e5')).toBeUndefined();
  });
  it('as far as possible: a blocked intruder stays', () => {
    let s = cardGame({ hands: [['TRP-C04'], []] });
    s = playCardOk(s, 0, 'TRP-C04', [Q('f6')]);
    s = moves(s, 'a2a3', 'g8f6');
    expect(at(s, 'f6')?.type).toBe('N');
    expect(set(s, 0)).toHaveLength(0);
  });
});

describe('TRP-C05 Booby Trap', () => {
  it('the piece that captures your trapped pawn is Frozen 2', () => {
    let s = cardGame({ hands: [['TRP-C05'], []] });
    s = moves(s, 'e2e4', 'd7d5');
    s = playCardOk(s, 0, 'TRP-C05', [P(s, 'e4')]);
    s = moves(s, 'a2a3', 'd5e4');
    expect(at(s, 'e4')!.st.find((x) => x.k === 'frozen')?.n).toBe(2);
  });
  it('pawns only', () => {
    const s = cardGame({ hands: [['TRP-C05'], []] });
    expect(apply(s, 0, { t: 'PLAY_CARD', iid: iidOf(s, 0, 'TRP-C05'), picks: [P(s, 'b1')] }).ok).toBe(false);
  });
});

describe('TRP-C06 Sticky Bomb', () => {
  const fen = '4k3/8/8/3n4/1p1p4/2N5/1P6/4K3 w - - 0 1';
  it('when the piece is captured, enemy pieces next to that square are Frozen 1', () => {
    let s = cardGame({ fen, hands: [['TRP-C06'], []] });
    s = playCardOk(s, 0, 'TRP-C06', [P(s, 'c3')]);
    s = moves(s, 'e1e2', 'd5c3');
    expect(hasSt(s, 'b4', 'frozen')).toBe(true);
    expect(hasSt(s, 'd4', 'frozen')).toBe(true);
  });
  it('the capturer itself and your own pieces are spared', () => {
    let s = cardGame({ fen, hands: [['TRP-C06'], []] });
    s = playCardOk(s, 0, 'TRP-C06', [P(s, 'c3')]);
    s = moves(s, 'e1e2', 'd5c3');
    expect(hasSt(s, 'c3', 'frozen')).toBe(false);
    expect(hasSt(s, 'b2', 'frozen')).toBe(false);
  });
});

describe('TRP-C07 Alarm Bell', () => {
  it('you see the enemy hand until the end of your next turn', () => {
    let s = springOnE5('TRP-C07', 'e7e5', { hands1: ['EFF-C01'] });
    expect(projectFor(s, 0).players[1].hand?.map((c) => c.id)).toEqual(['EFF-C01']);
    s = mv(s, 'a3a4');
    expect(projectFor(s, 0).players[1].hand).toBeUndefined();
  });
  it('reveals nothing until it is triggered', () => {
    let s = cardGame({ hands: [['TRP-C07'], ['EFF-C01']] });
    s = playCardOk(s, 0, 'TRP-C07', [Q('e5')]);
    s = moves(s, 'a2a3', 'd7d5');
    expect(projectFor(s, 0).players[1].hand).toBeUndefined();
  });
});

describe('TRP-C08 Horse Trap', () => {
  it('an enemy knight landing there is Frozen 3', () => {
    const s = springOnE5('TRP-C08', 'g6e5', { fen: KN });
    expect(at(s, 'e5')!.st.find((x) => x.k === 'frozen')?.n).toBe(3);
  });
  it('other pieces do not trigger it', () => {
    const s = springOnE5('TRP-C08');
    expect(hasSt(s, 'e5', 'frozen')).toBe(false);
    expect(set(s, 0)).toHaveLength(1);
  });
});

describe('TRP-C09 Switcheroo', () => {
  it('you swap the intruder with one of your pawns (your choice)', () => {
    let s = springOnE5('TRP-C09');
    expect(phaseOf(s)).toBe('prompt');
    expect(s.prompt!.side).toBe(0);
    s = respond(s, [P(s, 'h2')]);
    expect(at(s, 'e5')?.color).toBe(0);
    expect(at(s, 'h2')?.color).toBe(1);
    expect(s.turn.side).toBe(0);
  });
  it('a swap that would expose your king is not offered', () => {
    let s = cardGame({ fen: '4k2q/8/8/8/8/8/3P3P/4K3 w - - 0 1', hands: [['TRP-C09'], []] });
    s = playCardOk(s, 0, 'TRP-C09', [Q('e5')]);
    s = moves(s, 'h2h3', 'h8e5');
    expect(apply(s, 0, { t: 'PROMPT_RESPONSE', picks: [P(s, 'd2')] }).ok).toBe(false);
    s = respond(s, [P(s, 'h3')]);
    expect(at(s, 'h3')?.type).toBe('Q');
  });
});

describe('TRP-C10 Static Shock', () => {
  it('the intruder is Disarmed for its next turn', () => {
    let s = springOnE5('TRP-C10');
    s = mv(s, 'd2d4');
    expect(canMove(s, 'e5d4')).toBe(false);
    expect(canMove(s, 'e5e4')).toBe(true);
  });
  it('wears off after that turn', () => {
    let s = springOnE5('TRP-C10');
    s = moves(s, 'd2d3', 'h7h6', 'd3d4');
    expect(canMove(s, 'e5d4')).toBe(true);
  });
});

describe('TRP-C11 Whistle', () => {
  const setup = () => {
    let s = cardGame({ hands: [['TRP-C11'], []] });
    s = playCardOk(s, 0, 'TRP-C11');
    return moves(s, 'e2e4', 'd7d5', 'a2a3', 'd5e4');
  };
  it('when the enemy captures one of your pieces you may step a pawn forward for free', () => {
    let s = setup();
    expect(phaseOf(s)).toBe('prompt');
    s = respond(s, [P(s, 'h2')]);
    expect(at(s, 'h3')?.type).toBe('P');
    expect(s.turn.side).toBe(0);
  });
  it('the step is optional and your own captures do not trigger it', () => {
    const s = respond(setup(), null);
    expect(at(s, 'h2')?.type).toBe('P');
    let t = cardGame({ hands: [['TRP-C11'], []] });
    t = playCardOk(t, 0, 'TRP-C11');
    t = moves(t, 'e2e4', 'd7d5', 'e4d5');
    expect(phaseOf(t)).toBe('main');
    expect(set(t, 0)).toHaveLength(1);
  });
});

describe('TRP-C12 Gag Trap', () => {
  it("the intruder's owner is Silenced for their next turn", () => {
    let s = springOnE5('TRP-C12', 'e7e5', { hands1: ['EFF-C01'] });
    s = mv(s, 'a3a4');
    expect(apply(s, 1, { t: 'PLAY_CARD', iid: iidOf(s, 1, 'EFF-C01'), picks: [P(s, 'd7')] }).ok).toBe(false);
  });
  it('lifts after that turn', () => {
    let s = springOnE5('TRP-C12', 'e7e5', { hands1: ['EFF-C01'] });
    s = moves(s, 'a3a4', 'h7h6', 'a4a5');
    expect(getPlayerStatus(s, 1, 'silenced')).toBeUndefined();
    s = playCardOk(s, 1, 'EFF-C01', [P(s, 'd7')]);
    expect(hasSt(s, 'd7', 'shielded')).toBe(true);
  });
});

describe('TRP-C13 Butterfingers', () => {
  it('locks the card the enemy has held longest for 3 turns', () => {
    let s = cardGame({ hands: [['TRP-C13'], []] });
    s.players[1].hand.push(
      { iid: s.nextId++, id: 'STG-C01', got: 0 },
      { iid: s.nextId++, id: 'EFF-C01', got: 0 },
    );
    s = playCardOk(s, 0, 'TRP-C13', [Q('e5')]);
    s = moves(s, 'a2a3', 'e7e5');
    expect(s.players[1].hand.find((c) => c.id === 'STG-C01')?.locked).toBe(3);
    expect(s.players[1].hand.find((c) => c.id === 'EFF-C01')?.locked).toBeUndefined();
  });
  it('Keepsakes are immune', () => {
    let s = cardGame({ hands: [['TRP-C13'], []] });
    s.players[1].hand.push(
      { iid: s.nextId++, id: 'STG-C01', got: 0, keep: true },
      { iid: s.nextId++, id: 'EFF-C01', got: 1 },
    );
    s = playCardOk(s, 0, 'TRP-C13', [Q('e5')]);
    s = moves(s, 'a2a3', 'e7e5');
    expect(s.players[1].hand.find((c) => c.id === 'STG-C01')?.locked).toBeUndefined();
    expect(s.players[1].hand.find((c) => c.id === 'EFF-C01')?.locked).toBe(3);
  });
});

describe('TRP-C14 Trip Rope', () => {
  it('the intruder is Frozen 1 and Marked', () => {
    const s = springOnE5('TRP-C14');
    expect(hasSt(s, 'e5', 'frozen')).toBe(true);
    expect(hasSt(s, 'e5', 'marked')).toBe(true);
  });
  it('a Marked piece cannot then be Shielded', () => {
    let s = springOnE5('TRP-C14', 'e7e5', { hands1: ['EFF-C01'] });
    s = mv(s, 'a3a4');
    expect(apply(s, 1, { t: 'PLAY_CARD', iid: iidOf(s, 1, 'EFF-C01'), picks: [P(s, 'e5')] }).ok).toBe(false);
  });
});

describe('TRP-R01 Shrapnel Mine', () => {
  const fen = '4k3/7p/3p1pn1/8/8/8/7P/4K3 w - - 0 1';
  it('enemy pawns next to the intruder are destroyed; the intruder is Frozen 2', () => {
    const s = springOnE5('TRP-R01', 'g6e5', { fen });
    expect(at(s, 'd6')).toBeUndefined();
    expect(at(s, 'f6')).toBeUndefined();
    expect(at(s, 'e5')!.st.find((x) => x.k === 'frozen')?.n).toBe(2);
  });
  it('Shielded pawns survive', () => {
    let s = cardGame({ fen, hands: [['TRP-R01'], []] });
    giveStatus(s, 'd6', 'shielded', 3, 1);
    s = playCardOk(s, 0, 'TRP-R01', [Q('e5')]);
    s = moves(s, 'h2h3', 'g6e5');
    expect(at(s, 'd6')?.type).toBe('P');
    expect(at(s, 'f6')).toBeUndefined();
  });
});

describe('TRP-R02 Poison Dart', () => {
  it('the piece that captures your trapped piece becomes Doomed(3)', () => {
    let s = cardGame({ hands: [['TRP-R02'], []] });
    s = moves(s, 'e2e4', 'd7d5');
    s = playCardOk(s, 0, 'TRP-R02', [P(s, 'e4')]);
    s = moves(s, 'a2a3', 'd5e4');
    expect(at(s, 'e4')!.st.find((x) => x.k === 'doomed')?.n).toBe(3);
  });
  it('a king that captures it is immune', () => {
    let s = cardGame({ fen: '8/7p/8/8/8/4k3/4N2P/K7 b - - 0 1', hands: [[], []] });
    give(s, 0, 'TRP-R02');
    s = mv(s, 'h7h6');
    s = playCardOk(s, 0, 'TRP-R02', [P(s, 'e2')]);
    s = mv(s, 'a1b1');
    s = mv(s, 'e3e2');
    expect(hasSt(s, 'e2', 'doomed')).toBe(false);
  });
});

describe('TRP-R03 Lost Compass', () => {
  it("the intruder teleports to a random empty square on its owner's first two ranks", () => {
    const s = springOnE5('TRP-R03', 'g6e5', { fen: KN });
    const n = s.pieces.find((p) => p.type === 'N')!;
    expect(n.sq).toBeGreaterThanOrEqual(48);
  });
  it('the destination is seeded: the same game picks the same square', () => {
    const a = springOnE5('TRP-R03', 'g6e5', { fen: KN });
    const b = springOnE5('TRP-R03', 'g6e5', { fen: KN });
    expect(a.pieces.find((p) => p.type === 'N')!.sq).toBe(b.pieces.find((p) => p.type === 'N')!.sq);
  });
});

describe("TRP-R04 Hunter's Pit", () => {
  it('destroys the first enemy piece of the chosen type', () => {
    let s = cardGame({ fen: KN, hands: [['TRP-R04'], []] });
    s = playCardOk(s, 0, 'TRP-R04', [Q('e5'), TY('N')]);
    s = moves(s, 'h2h3', 'g6e5');
    expect(at(s, 'e5')).toBeUndefined();
  });
  it('other types pass, and the choice stays secret', () => {
    let s = cardGame({ fen: KN, hands: [['TRP-R04'], []] });
    s = playCardOk(s, 0, 'TRP-R04', [Q('e5'), TY('B')]);
    expect(JSON.stringify(projectFor(s, 1))).not.toContain('"choice"');
    s = moves(s, 'h2h3', 'g6e5');
    expect(at(s, 'e5')?.type).toBe('N');
    expect(set(s, 0)).toHaveLength(1);
  });
});

describe('TRP-R05 Rook Cage', () => {
  const fen = '4k2r/7p/8/8/8/8/7P/4K3 w - - 0 1';
  it('an enemy rook landing there is Frozen 4 and Marked', () => {
    let s = cardGame({ fen, hands: [['TRP-R05'], []] });
    s = playCardOk(s, 0, 'TRP-R05', [Q('f8')]);
    s = moves(s, 'h2h3', 'h8f8');
    expect(at(s, 'f8')!.st.find((x) => x.k === 'frozen')?.n).toBe(4);
    expect(hasSt(s, 'f8', 'marked')).toBe(true);
  });
  it('other pieces do not trigger it', () => {
    const s = springOnE5('TRP-R05', 'g6e5', { fen: KN });
    expect(set(s, 0)).toHaveLength(1);
  });
});

describe('TRP-R06 Pickpocket Trap', () => {
  it("the intruder's owner discards a random held card", () => {
    const s = springOnE5('TRP-R06', 'e7e5', { hands1: ['EFF-C01', 'STG-C01'] });
    expect(s.players[1].hand).toHaveLength(1);
  });
  it('Keepsakes are safe; an empty hand loses nothing', () => {
    let s = cardGame({ hands: [['TRP-R06'], ['EFF-C01']] });
    s.players[1].hand[0]!.keep = true;
    s = playCardOk(s, 0, 'TRP-R06', [Q('e5')]);
    s = moves(s, 'a2a3', 'e7e5');
    expect(s.players[1].hand).toHaveLength(1);
    expect(set(s, 0)).toHaveLength(0);
  });
});

describe('TRP-R07 Bear Trap', () => {
  it('the intruder is Frozen 2 and you get an extra move next turn', () => {
    let s = springOnE5('TRP-R07');
    expect(at(s, 'e5')!.st.find((x) => x.k === 'frozen')?.n).toBe(2);
    expect(s.turn.extra).toHaveLength(1);
    s = mv(s, 'd2d4');
    expect(phaseOf(s)).toBe('extra');
    s = mv(s, 'c2c4');
    expect(s.turn.side).toBe(1);
  });
  it('an intruder with Resolve shrugs off the freeze; the extra move is still yours', () => {
    let s = cardGame({ fen: KN, hands: [['TRP-R07'], []] });
    giveStatus(s, 'g6', 'resolve', 3, 1);
    s = playCardOk(s, 0, 'TRP-R07', [Q('e5')]);
    s = moves(s, 'h2h3', 'g6e5');
    expect(hasSt(s, 'e5', 'frozen')).toBe(false);
    expect(s.turn.extra).toHaveLength(1);
  });
});

describe('TRP-R08 Cave-In', () => {
  it('the 8 surrounding squares become Rubble for 3 turns; the intruder is Frozen 1', () => {
    const s = springOnE5('TRP-R08');
    const r = eff(s, 'rubble')!;
    expect([...r.sqs!].sort((a, b) => a - b)).toEqual(
      ['d4', 'e4', 'f4', 'd5', 'f5', 'd6', 'e6', 'f6'].map((x) => parseSq(x)).sort((a, b) => a - b),
    );
    expect(hasSt(s, 'e5', 'frozen')).toBe(true);
  });
  it('sliders cannot enter or pass the rubble', () => {
    const s = springOnE5('TRP-R08', 'e7e5', { fen: '4k3/4p3/8/R7/8/8/7P/4K3 w - - 0 1' });
    expect(canMove(s, 'a5c5')).toBe(true);
    expect(canMove(s, 'a5d5')).toBe(false);
  });
});

describe('TRP-R09 Shockburst', () => {
  const fen = '4k3/8/8/3n4/1p1p4/2N5/1P6/4K3 w - - 0 1';
  it('when the piece is captured, every adjacent piece is pushed one square away', () => {
    let s = cardGame({ fen, hands: [['TRP-R09'], []] });
    s = playCardOk(s, 0, 'TRP-R09', [P(s, 'c3')]);
    s = moves(s, 'e1e2', 'd5c3');
    expect(at(s, 'a5')?.color).toBe(1); // b4 -> a5
    expect(at(s, 'e5')?.color).toBe(1); // d4 -> e5
    expect(at(s, 'a1')?.color).toBe(0); // b2 -> a1
  });
  it('the capturer standing on the square is not pushed', () => {
    let s = cardGame({ fen, hands: [['TRP-R09'], []] });
    s = playCardOk(s, 0, 'TRP-R09', [P(s, 'c3')]);
    s = moves(s, 'e1e2', 'd5c3');
    expect(at(s, 'c3')?.type).toBe('N');
    expect(at(s, 'c3')?.color).toBe(1);
  });
});

describe('TRP-R10 Parting Gift', () => {
  it('when the piece is captured, a pawn appears on an empty square of your 2nd rank', () => {
    let s = cardGame({ fen: '4k3/8/8/3n4/8/2N5/8/4K3 w - - 0 1', hands: [['TRP-R10'], []] });
    s = playCardOk(s, 0, 'TRP-R10', [P(s, 'c3')]);
    s = moves(s, 'e1f1', 'd5c3');
    const pawns = s.pieces.filter((p) => p.color === 0 && p.type === 'P');
    expect(pawns).toHaveLength(1);
    expect(Math.floor(pawns[0]!.sq / 8)).toBe(1);
  });
  it('nothing spawns if the trapped piece is destroyed instead of captured', () => {
    let s = cardGame({ fen: '4k3/8/8/3n4/8/2N5/7P/4K3 w - - 0 1', hands: [['TRP-R10'], ['ATK-E02']] });
    s = playCardOk(s, 0, 'TRP-R10', [P(s, 'c3')]);
    giveStatus(s, 'c3', 'frozen', 2, 1);
    s = mv(s, 'e1f1');
    s = playCardOk(s, 1, 'ATK-E02', [P(s, 'c3')]);
    expect(s.pieces.filter((p) => p.color === 0 && p.type === 'P')).toHaveLength(1);
    expect(set(s, 0)).toHaveLength(0);
  });
});

describe('TRP-R11 Compulsion', () => {
  it("the enemy's next move must be made by the intruder", () => {
    let s = springOnE5('TRP-R11', 'g6e5', { fen: KN });
    s = mv(s, 'h3h4');
    const ms = legalMovesFor(s, 1);
    expect(ms.length).toBeGreaterThan(0);
    expect(ms.every((m) => m.from === parseSq('e5'))).toBe(true);
  });
  it('if the intruder cannot move, any move is allowed', () => {
    let s = springOnE5('TRP-R11', 'g6e5', { fen: KN });
    giveStatus(s, 'e5', 'frozen', 1, 0);
    s = mv(s, 'h3h4');
    expect(legalMovesFor(s, 1).some((m) => m.from === parseSq('h7'))).toBe(true);
  });
});

describe('TRP-R12 Scarecrow', () => {
  it('the intruder and adjacent enemy pieces are pushed one square toward their back rank', () => {
    const s = springOnE5('TRP-R12', 'g6e5', { fen: '4k3/8/3p2n1/8/8/8/7P/4K3 w - - 0 1' });
    expect(at(s, 'e6')?.type).toBe('N');
    expect(at(s, 'd7')?.type).toBe('P');
  });
  it('blocked pieces stay where they are', () => {
    const s = springOnE5('TRP-R12', 'g6e5', { fen: '4k3/4p3/4p1n1/8/8/8/7P/4K3 w - - 0 1' });
    expect(at(s, 'e5')?.type).toBe('N');
  });
});

describe('TRP-E01 Landmine', () => {
  it('the first enemy piece to land there is destroyed', () => {
    const s = springOnE5('TRP-E01', 'g6e5', { fen: KN });
    expect(at(s, 'e5')).toBeUndefined();
    expect(s.players[1].captured.at(-1)?.type).toBe('N');
  });
  it('a Shielded piece survives, but the mine is spent', () => {
    let s = cardGame({ fen: KN, hands: [['TRP-E01'], []] });
    giveStatus(s, 'g6', 'shielded', 3, 1);
    s = playCardOk(s, 0, 'TRP-E01', [Q('e5')]);
    s = moves(s, 'h2h3', 'g6e5');
    expect(at(s, 'e5')?.type).toBe('N');
    expect(set(s, 0)).toHaveLength(0);
  });
});

describe('TRP-E02 Turncoat', () => {
  it('the intruder is controlled by you for 4 turns, then returns', () => {
    let s = springOnE5('TRP-E02', 'g6e5', { fen: KN });
    expect(at(s, 'e5')?.ctrl).toBe(0);
    s = mv(s, 'e5f3');
    expect(at(s, 'f3')?.ctrl).toBe(0);
    s = moves(s, 'h7h6', 'e1d1', 'h6h5', 'd1c1', 'e8d8', 'c1b1');
    expect(at(s, 'f3')?.ctrl).toBe(1);
  });
  it('queens are immune', () => {
    let s = cardGame({ fen: '4k2q/8/8/8/8/8/7P/4K3 w - - 0 1', hands: [['TRP-E02'], []] });
    s = playCardOk(s, 0, 'TRP-E02', [Q('e5')]);
    s = moves(s, 'h2h3', 'h8e5');
    expect(at(s, 'e5')?.ctrl).toBe(1);
    expect(set(s, 0)).toHaveLength(1);
  });
});

describe('TRP-E03 Domino Blast', () => {
  it('enemy pawns and knights within 2 are destroyed; other enemy pieces Frozen 2', () => {
    const fen = '4k3/8/3b4/4p3/8/8/5n1P/4K3 b - - 0 1';
    let s = cardGame({ fen, hands: [['TRP-E03'], []] });
    s = mv(s, 'e8d8');
    s = playCardOk(s, 0, 'TRP-E03', [Q('e4')]);
    s = mv(s, 'h2h3');
    s = mv(s, 'e5e4');
    expect(at(s, 'e4')).toBeUndefined();
    expect(at(s, 'f2')).toBeUndefined();
    expect(hasSt(s, 'd6', 'frozen')).toBe(true);
  });
  it('your own pieces and kings are untouched', () => {
    const fen = '8/7p/3k4/4p3/3P4/8/7P/4K3 b - - 0 1';
    let s = cardGame({ fen, hands: [['TRP-E03'], []] });
    s = mv(s, 'h7h6');
    s = playCardOk(s, 0, 'TRP-E03', [Q('e4')]);
    s = mv(s, 'h2h3');
    s = mv(s, 'e5e4');
    expect(at(s, 'e4')).toBeUndefined();
    expect(at(s, 'd4')?.color).toBe(0);
    expect(at(s, 'd6')?.type).toBe('K');
  });
});

describe('TRP-E04 Trojan Pawn', () => {
  it('the piece that captures your trapped pawn is destroyed too', () => {
    let s = cardGame({ hands: [['TRP-E04'], []] });
    s = moves(s, 'e2e4', 'd7d5');
    s = playCardOk(s, 0, 'TRP-E04', [P(s, 'e4')]);
    s = moves(s, 'a2a3', 'd5e4');
    expect(at(s, 'e4')).toBeUndefined();
    expect(s.turn.side).toBe(0);
    expect(s.players[1].captured.at(-1)?.type).toBe('P');
  });
  it('pawns only', () => {
    const s = cardGame({ hands: [['TRP-E04'], []] });
    expect(apply(s, 0, { t: 'PLAY_CARD', iid: iidOf(s, 0, 'TRP-E04'), picks: [P(s, 'g1')] }).ok).toBe(false);
  });
});

describe('TRP-E05 Time Bomb', () => {
  it('the intruder gets a visible Fuse(3) and explodes at the end of its owner’s third turn', () => {
    let s = springOnE5('TRP-E05', 'g6e5', { fen: '4k3/7p/6n1/8/3P4/8/7P/4K3 w - - 0 1' });
    expect(
      projectFor(s, 1)
        .pieces.find((p) => p.sq === parseSq('e5'))!
        .st.some((x) => x.k === 'fuse'),
    ).toBe(true);
    s = moves(s, 'h3h4', 'e8d8', 'e1d1', 'd8e8', 'd1c1');
    expect(at(s, 'e5')?.type).toBe('N');
    s = mv(s, 'e8d8');
    expect(at(s, 'e5')).toBeUndefined();
    expect(at(s, 'd4')).toBeUndefined(); // adjacent white pawn caught in the blast
  });
  it('kings near the blast survive', () => {
    let s = springOnE5('TRP-E05', 'g6e5', { fen: '8/7p/3k2n1/8/8/8/7P/4K3 w - - 0 1' });
    s = moves(s, 'h3h4', 'h7h6', 'e1d1', 'h6h5', 'd1c1', 'd6e6');
    expect(at(s, 'e5')).toBeUndefined();
    expect(at(s, 'e6')?.type).toBe('K');
  });
});

describe('TRP-E06 Oubliette', () => {
  it('the intruder is Banished for 4 turns', () => {
    const s = springOnE5('TRP-E06', 'g6e5', { fen: KN });
    const n = s.pieces.find((p) => p.type === 'N')!;
    expect(n.sq).toBe(-1);
    expect(projectFor(s, 0).pieces.some((p) => p.id === n.id)).toBe(false);
  });
  it("then returns to a random empty square on its owner's first two ranks", () => {
    let s = springOnE5('TRP-E06', 'g6e5', { fen: KN });
    s = moves(s, 'h3h4', 'h7h6', 'e1d1', 'h6h5', 'd1c1', 'e8d8', 'c1b1', 'd8e8', 'b1a1');
    const n = s.pieces.find((p) => p.type === 'N')!;
    expect(n.sq).toBeGreaterThanOrEqual(48);
  });
});

describe('TRP-L01 Divine Retribution', () => {
  const fen = '4k3/7p/8/8/3n4/8/2N4P/4K3 b - - 0 1';
  it('the first enemy capture of a non-pawn piece is reversed and the capturer destroyed', () => {
    let s = cardGame({ fen, hands: [['TRP-L01'], []] });
    s = mv(s, 'h7h6');
    s = playCardOk(s, 0, 'TRP-L01');
    s = mv(s, 'h2h3');
    s = mv(s, 'd4c2');
    expect(at(s, 'c2')?.color).toBe(0);
    expect(s.pieces.some((p) => p.color === 1 && p.type === 'N')).toBe(false);
    expect(set(s, 0)).toHaveLength(0);
  });
  it('pawn captures do not trigger it', () => {
    let s = cardGame({ hands: [['TRP-L01'], []] });
    s = playCardOk(s, 0, 'TRP-L01');
    s = moves(s, 'e2e4', 'd7d5', 'a2a3', 'd5e4');
    expect(at(s, 'e4')?.color).toBe(1);
    expect(set(s, 0)).toHaveLength(1);
  });
});

describe("TRP-L02 No Man's Land", () => {
  it('5 hidden mines in the enemy half; only you see them', () => {
    let s = cardGame({ hands: [['TRP-L02'], []] });
    s = playCardOk(s, 0, 'TRP-L02');
    const mines = eff(s, 'mines')!;
    expect(mines.sqs).toHaveLength(5);
    expect(mines.sqs!.every((q) => q >= 32)).toBe(true);
    expect(projectFor(s, 0).effects.some((e) => e.k === 'mines')).toBe(true);
    expect(projectFor(s, 1).effects.some((e) => e.k === 'mines')).toBe(false);
  });
  it('a mine destroys the first enemy piece to land on it and is spent', () => {
    let s = cardGame({ hands: [['TRP-L02'], []] });
    s = playCardOk(s, 0, 'TRP-L02');
    s = mv(s, 'a2a3');
    // Ranks 7-8 are full, so every mine is on rank 5 or 6: some pawn can always reach one.
    const mines = eff(s, 'mines')!.sqs!;
    const m = legalMovesFor(s, 1).find((x) => mines.includes(x.to))!;
    s = applyOrThrow(s, 1, { t: 'MOVE', from: m.from, to: m.to }).state;
    expect(s.pieces.some((p) => p.id === m.pid && p.sq >= 0)).toBe(false);
    expect(eff(s, 'mines')!.sqs).toHaveLength(4);
    expect(projectFor(s, 1).effects.some((e) => e.k === 'mines')).toBe(false);
  });
});
