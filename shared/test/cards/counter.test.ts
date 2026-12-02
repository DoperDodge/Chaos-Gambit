/** Hand-written COUNTER card tests (§12, §8.5 ladder). Counter (CTR-C01): anchors.test.ts. */
import { describe, expect, it } from 'vitest';
import { apply, getPlayerStatus, mustCard, phaseOf, type GameState } from '../../src/index.js';
import {
  A,
  at,
  cardGame,
  eff,
  giveStatus,
  hasSt,
  moves,
  mv,
  P,
  pass,
  playCardOk,
  Q,
  respond,
} from '../helpers/cards.js';

const fd = (s: GameState, side: 0 | 1) => s.players[side].faceDown;

/** White to move with Black's counter `id` set (start position unless a FEN with h-pawns is given). */
function blackSets(id: string, o: { fen?: string; white?: string[]; black?: string[] } = {}): GameState {
  let s = cardGame({ ...(o.fen ? { fen: o.fen } : {}), hands: [o.white ?? [], [id, ...(o.black ?? [])]] });
  s = mv(s, o.fen ? 'h2h3' : 'e2e4');
  s = playCardOk(s, 1, id);
  return mv(s, o.fen ? 'h7h6' : 'e7e5');
}

describe('CTR-C02 Nullify', () => {
  it('cancels a Rare Stage card', () => {
    let s = blackSets('CTR-C02', { white: ['STG-R01'] });
    s = playCardOk(s, 0, 'STG-R01', [A('a3')]);
    expect(eff(s, 'graveyard')).toBeUndefined();
    expect(fd(s, 1)).toHaveLength(0);
  });
  it('lets a Common Stage card through', () => {
    let s = blackSets('CTR-C02', { white: ['STG-C01'] });
    s = playCardOk(s, 0, 'STG-C01', [Q('a3')]);
    expect(eff(s, 'mud')).toBeDefined();
    expect(fd(s, 1)).toHaveLength(1);
  });
});

describe('CTR-C03 Hush', () => {
  it('cancels a Rare Effect card', () => {
    let s = blackSets('CTR-C03', { white: ['EFF-R01'] });
    s = playCardOk(s, 0, 'EFF-R01', [P(s, 'd2')]);
    expect(hasSt(s, 'd2', 'shielded')).toBe(false);
    expect(fd(s, 1)).toHaveLength(0);
  });
  it('lets an Epic Effect through', () => {
    let s = blackSets('CTR-C03', { white: ['EFF-E02'] });
    s = playCardOk(s, 0, 'EFF-E02');
    expect(hasSt(s, 'd2', 'shielded')).toBe(true);
    expect(fd(s, 1)).toHaveLength(1);
  });
});

describe('CTR-C04 Interrupt', () => {
  it('ignores Common Rituals', () => {
    let s = blackSets('CTR-C04', { white: ['RIT-C02'] });
    s = playCardOk(s, 0, 'RIT-C02', [P(s, 'a2')]);
    expect(s.players[0].hand).toHaveLength(1);
    expect(fd(s, 1)).toHaveLength(1);
  });
  it('ignores Rare cards of other classes', () => {
    let s = blackSets('CTR-C04', { white: ['EFF-R01'] });
    s = playCardOk(s, 0, 'EFF-R01', [P(s, 'd2')]);
    expect(hasSt(s, 'd2', 'shielded')).toBe(true);
    expect(fd(s, 1)).toHaveLength(1);
  });
});

describe('CTR-C05 Seal', () => {
  it('only Rare Realms: a Legendary Realm goes through', () => {
    let s = blackSets('CTR-C05', { white: ['RLM-L01'] });
    s = playCardOk(s, 0, 'RLM-L01');
    expect(s.realm).not.toBeNull();
    expect(fd(s, 1)).toHaveLength(1);
  });
  it('ignores Rare cards of other classes', () => {
    let s = blackSets('CTR-C05', { white: ['STG-R01'] });
    s = playCardOk(s, 0, 'STG-R01', [A('a3')]);
    expect(eff(s, 'graveyard')).toBeDefined();
  });
});

describe('CTR-C06 Ward', () => {
  it('ignores Rare Stage cards', () => {
    let s = blackSets('CTR-C06', { white: ['STG-R04'] });
    s = playCardOk(s, 0, 'STG-R04', [A('a3')]);
    expect(eff(s, 'permafrost')).toBeDefined();
    expect(fd(s, 1)).toHaveLength(1);
  });
  it('ignores Rare Effect cards', () => {
    let s = blackSets('CTR-C06', { white: ['EFF-R02'] });
    s = playCardOk(s, 0, 'EFF-R02', [P(s, 'g1')]);
    expect(hasSt(s, 'g1', 'hasted')).toBe(true);
  });
});

describe('CTR-C07 Defuse', () => {
  const setup = (trap: string) => {
    let s = cardGame({ hands: [[trap], ['CTR-C07']] });
    s = mv(s, 'a2a3');
    s = playCardOk(s, 1, 'CTR-C07');
    s = mv(s, 'h7h6');
    s = playCardOk(s, 0, trap, [Q('e5')]);
    return moves(s, 'a3a4', 'e7e5');
  };
  it('negates a Rare trap that springs on your piece; the trap is destroyed', () => {
    const s = setup('TRP-R07');
    expect(hasSt(s, 'e5', 'frozen')).toBe(false);
    expect(s.turn.extra).toHaveLength(0);
    expect(fd(s, 0)).toHaveLength(0);
    expect(fd(s, 1)).toHaveLength(0);
  });
  it('does not stop Common traps', () => {
    const s = setup('TRP-C01');
    expect(hasSt(s, 'e5', 'frozen')).toBe(true);
    expect(fd(s, 1)).toHaveLength(1);
  });
});

describe('CTR-C08 Bait & Switch', () => {
  it('cancels the enemy Counter that fires at your Rare card, which then resolves', () => {
    let s = cardGame({ hands: [['CTR-C08', 'EFF-R01'], ['CTR-C03']] });
    s = playCardOk(s, 0, 'CTR-C08');
    s = mv(s, 'e2e4');
    s = playCardOk(s, 1, 'CTR-C03');
    s = mv(s, 'e7e5');
    s = playCardOk(s, 0, 'EFF-R01', [P(s, 'd2')]);
    expect(hasSt(s, 'd2', 'shielded')).toBe(true);
    expect(fd(s, 0)).toHaveLength(0);
    expect(fd(s, 1)).toHaveLength(0);
  });
  it('does not protect Epic cards', () => {
    let s = cardGame({ hands: [['CTR-C08', 'EFF-E02'], ['CTR-R04']] });
    s = playCardOk(s, 0, 'CTR-C08');
    s = mv(s, 'e2e4');
    s = playCardOk(s, 1, 'CTR-R04');
    s = mv(s, 'e7e5');
    s = playCardOk(s, 0, 'EFF-E02');
    expect(hasSt(s, 'd2', 'shielded')).toBe(false);
    expect(fd(s, 0)).toHaveLength(1);
  });
});

describe('CTR-C09 Parry', () => {
  const setup = () => {
    let s = blackSets('CTR-C09', { white: ['ATK-R03'] });
    s = moves(s, 'g1f3', 'g8f6');
    return playCardOk(s, 0, 'ATK-R03', [P(s, 'f6')]);
  };
  it('cancels a Rare Attack on your piece, which may then step a square', () => {
    let s = setup();
    expect(hasSt(s, 'f6', 'doomed')).toBe(false);
    expect(phaseOf(s)).toBe('prompt');
    expect(s.prompt!.side).toBe(1);
    s = respond(s, [Q('g6')]);
    expect(at(s, 'g6')?.type).toBe('N');
    expect(s.turn.side).toBe(0);
    expect(phaseOf(s)).toBe('main');
  });
  it('the step is optional', () => {
    const s = respond(setup(), null);
    expect(at(s, 'f6')?.type).toBe('N');
  });
});

describe('CTR-C10 Rope-a-Dope', () => {
  it('cancels a Rare Attack on your piece and Shields it for 2 turns', () => {
    let s = blackSets('CTR-C10', { white: ['ATK-R03'] });
    s = playCardOk(s, 0, 'ATK-R03', [P(s, 'e5')]);
    expect(hasSt(s, 'e5', 'doomed')).toBe(false);
    expect(at(s, 'e5')!.st.find((x) => x.k === 'shielded')?.n).toBe(2);
  });
  it('ignores Common Attacks', () => {
    let s = blackSets('CTR-C10', { white: ['ATK-C01'] });
    s = playCardOk(s, 0, 'ATK-C01', [P(s, 'e5'), Q('f5')]);
    expect(at(s, 'f5')?.color).toBe(1);
    expect(fd(s, 1)).toHaveLength(1);
  });
});

describe('CTR-C11 Bluff', () => {
  it('never fires', () => {
    let s = blackSets('CTR-C11', { white: ['ATK-R03'] });
    s = playCardOk(s, 0, 'ATK-R03', [P(s, 'e5')]);
    expect(hasSt(s, 'e5', 'doomed')).toBe(true);
    expect(fd(s, 1)).toHaveLength(1);
  });
  it('when it expires after 5 of your turns you get a free Common card', () => {
    let s = blackSets('CTR-C11', { fen: '4k3/7p/8/8/8/8/7P/4K3 w - - 0 1' });
    expect(s.players[1].hand).toHaveLength(0);
    s = pass(s, 9, 2);
    expect(fd(s, 1)).toHaveLength(1);
    s = pass(s, 1, 3);
    expect(fd(s, 1)).toHaveLength(0);
    expect(s.players[1].hand).toHaveLength(1);
    expect(mustCard(s.players[1].hand[0]!.id).rarity).toBe('common');
  });
});

describe('CTR-C12 Salvage', () => {
  it('cancels a Rare Stage card and gives you a free Common card', () => {
    let s = blackSets('CTR-C12', { white: ['STG-R01'] });
    s = playCardOk(s, 0, 'STG-R01', [A('a3')]);
    expect(eff(s, 'graveyard')).toBeUndefined();
    expect(s.players[1].hand).toHaveLength(1);
    expect(mustCard(s.players[1].hand[0]!.id).rarity).toBe('common');
  });
  it('lets a Common card through', () => {
    let s = blackSets('CTR-C12', { white: ['STG-C01'] });
    s = playCardOk(s, 0, 'STG-C01', [Q('a3')]);
    expect(eff(s, 'mud')).toBeDefined();
    expect(s.players[1].hand).toHaveLength(0);
  });
});

describe('CTR-R01 Greater Counter', () => {
  it('cancels an Epic Attack on your pieces', () => {
    let s = blackSets('CTR-R01', { white: ['ATK-E02'] });
    giveStatus(s, 'e5', 'frozen', 1, 0);
    s = playCardOk(s, 0, 'ATK-E02', [P(s, 'e5')]);
    expect(at(s, 'e5')?.color).toBe(1);
    expect(fd(s, 1)).toHaveLength(0);
  });
  it('lets Rare Attacks through', () => {
    let s = blackSets('CTR-R01', { white: ['ATK-R03'] });
    s = playCardOk(s, 0, 'ATK-R03', [P(s, 'e5')]);
    expect(hasSt(s, 'e5', 'doomed')).toBe(true);
  });
});

describe('CTR-R02 Mirror Ward', () => {
  it('reflects an Epic Attack onto a random valid enemy target', () => {
    let s = blackSets('CTR-R02', { white: ['ATK-E02'] });
    giveStatus(s, 'e5', 'frozen', 1, 0);
    giveStatus(s, 'g1', 'frozen', 1, 1);
    s = playCardOk(s, 0, 'ATK-E02', [P(s, 'e5')]);
    expect(at(s, 'e5')?.color).toBe(1);
    expect(at(s, 'g1')).toBeUndefined();
  });
  it('with no valid enemy target it is simply cancelled', () => {
    let s = blackSets('CTR-R02', { white: ['ATK-E02'] });
    giveStatus(s, 'e5', 'frozen', 1, 0);
    s = playCardOk(s, 0, 'ATK-E02', [P(s, 'e5')]);
    expect(at(s, 'e5')?.color).toBe(1);
    expect(s.pieces.filter((p) => p.color === 0)).toHaveLength(16);
  });
});

describe('CTR-R03 Dispel Field', () => {
  it('cancels an Epic Stage card', () => {
    let s = blackSets('CTR-R03', { white: ['STG-E06'] });
    s = playCardOk(s, 0, 'STG-E06');
    expect(eff(s, 'eclipse')).toBeUndefined();
  });
  it('lets Rare Stage cards through', () => {
    let s = blackSets('CTR-R03', { white: ['STG-R01'] });
    s = playCardOk(s, 0, 'STG-R01', [A('a3')]);
    expect(eff(s, 'graveyard')).toBeDefined();
  });
});

describe('CTR-R04 Seal of Silence', () => {
  it('cancels an Epic Effect: the card is spent with no effect', () => {
    let s = blackSets('CTR-R04', { white: ['EFF-E02'] });
    s = playCardOk(s, 0, 'EFF-E02');
    expect(hasSt(s, 'd2', 'shielded')).toBe(false);
    expect(fd(s, 1)).toHaveLength(0);
    expect(s.players[0].hand.map((c) => c.id)).not.toContain('EFF-E02');
  });
  it('ignores Rare Effects and Epics of other classes', () => {
    let s = blackSets('CTR-R04', { white: ['EFF-R01', 'STG-E06'] });
    s = playCardOk(s, 0, 'EFF-R01', [P(s, 'd2')]);
    expect(hasSt(s, 'd2', 'shielded')).toBe(true);
    s = moves(s, 'g1f3', 'b8c6');
    s = playCardOk(s, 0, 'STG-E06');
    expect(eff(s, 'eclipse')).toBeDefined();
    expect(fd(s, 1)).toHaveLength(1);
  });
});

describe('CTR-R05 Trapbreaker', () => {
  const setup = (trap: string) => {
    let s = cardGame({ hands: [[trap], ['CTR-R05']] });
    s = mv(s, 'a2a3');
    s = playCardOk(s, 1, 'CTR-R05');
    s = mv(s, 'h7h6');
    s = playCardOk(s, 0, trap, [Q('e5')]);
    return moves(s, 'a3a4', 'e7e5');
  };
  it('negates an Epic trap springing on your piece', () => {
    const s = setup('TRP-E01');
    expect(at(s, 'e5')?.color).toBe(1);
    expect(fd(s, 0)).toHaveLength(0);
  });
  it('does not stop Rare traps', () => {
    const s = setup('TRP-R07');
    expect(hasSt(s, 'e5', 'frozen')).toBe(true);
    expect(fd(s, 1)).toHaveLength(1);
  });
});

describe('CTR-R06 Realmbreaker', () => {
  it('ignores Epic Stage cards', () => {
    let s = blackSets('CTR-R06', { white: ['STG-E06'] });
    s = playCardOk(s, 0, 'STG-E06');
    expect(eff(s, 'eclipse')).toBeDefined();
    expect(fd(s, 1)).toHaveLength(1);
  });
  it('ignores Legendary Realms (only Epic ones)', () => {
    let s = blackSets('CTR-R06', { white: ['RLM-L01'] });
    s = playCardOk(s, 0, 'RLM-L01');
    expect(s.realm).not.toBeNull();
  });
});

describe('CTR-E01 Divine Intervention', () => {
  it('cancels a Legendary Effect card', () => {
    let s = blackSets('CTR-E01', { white: ['EFF-L02'] });
    s = playCardOk(s, 0, 'EFF-L02');
    expect(hasSt(s, 'e1', 'warriorKing')).toBe(false);
    expect(fd(s, 1)).toHaveLength(0);
  });
  it('negates a Legendary trap that springs on your piece', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/3n4/8/2N4P/4K3 b - - 0 1', hands: [['TRP-L01'], ['CTR-E01']] });
    s = playCardOk(s, 1, 'CTR-E01');
    s = mv(s, 'h7h6');
    s = playCardOk(s, 0, 'TRP-L01');
    s = mv(s, 'h2h3');
    s = mv(s, 'd4c2');
    expect(at(s, 'c2')?.color).toBe(1);
    expect(fd(s, 0)).toHaveLength(0);
    expect(fd(s, 1)).toHaveLength(0);
  });
});

describe('CTR-E02 Reality Anchor', () => {
  it('cancels a Legendary Stage card', () => {
    let s = blackSets('CTR-E02', { white: ['STG-L01'] });
    s = playCardOk(s, 0, 'STG-L01');
    expect(at(s, 'e1')?.type).toBe('K');
    expect(fd(s, 1)).toHaveLength(0);
  });
  it('lets Legendary Effects through', () => {
    let s = blackSets('CTR-E02', { white: ['EFF-L02'] });
    s = playCardOk(s, 0, 'EFF-L02');
    expect(hasSt(s, 'e1', 'warriorKing')).toBe(true);
  });
});

describe('CTR-E03 Sacrificial Ward', () => {
  it('cancels any Legendary card, then you discard the rest of your hand', () => {
    let s = blackSets('CTR-E03', { white: ['EFF-L02'], black: ['EFF-C01', 'STG-C01'] });
    s = playCardOk(s, 0, 'EFF-L02');
    expect(hasSt(s, 'e1', 'warriorKing')).toBe(false);
    expect(s.players[1].hand).toHaveLength(0);
  });
  it('Keepsakes stay; Epic cards are not its business', () => {
    let s = blackSets('CTR-E03', { white: ['STG-L01', 'STG-E06'], black: ['EFF-C01', 'STG-C01'] });
    s.players[1].hand[0]!.keep = true;
    s = playCardOk(s, 0, 'STG-E06');
    expect(fd(s, 1)).toHaveLength(1);
    s = moves(s, 'g1f3', 'b8c6');
    s = playCardOk(s, 0, 'STG-L01');
    expect(s.players[1].hand.map((c) => c.id)).toEqual(['EFF-C01']);
  });
});

describe('CTR-L01 Stolen Fate', () => {
  it('cancels the card and you play its effect, choosing the targets', () => {
    let s = blackSets('CTR-L01', { white: ['EFF-C01'] });
    s = playCardOk(s, 0, 'EFF-C01', [P(s, 'd2')]);
    expect(hasSt(s, 'd2', 'shielded')).toBe(false);
    expect(phaseOf(s)).toBe('prompt');
    expect(s.prompt!.side).toBe(1);
    expect(apply(s, 1, { t: 'PROMPT_RESPONSE', picks: [P(s, 'd2')] }).ok).toBe(false); // not yours
    s = respond(s, [P(s, 'd7')]);
    expect(hasSt(s, 'd7', 'shielded')).toBe(true);
    expect(s.turn.side).toBe(0);
  });
  it('a card without targets resolves for you at once', () => {
    let s = blackSets('CTR-L01', { white: ['EFF-C13'] });
    s = playCardOk(s, 0, 'EFF-C13');
    expect(getPlayerStatus(s, 1, 'wheelRareBoost')?.v).toBe(2);
    expect(getPlayerStatus(s, 0, 'wheelRareBoost')).toBeUndefined();
    expect(s.players[0].hand.some((c) => c.id === 'EFF-C13')).toBe(false);
  });
});
