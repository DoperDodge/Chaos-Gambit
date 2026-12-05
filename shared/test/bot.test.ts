/**
 * The bot (M9): search correctness (mates, tactics, incremental hash/eval), the hidden-info
 * boundary, and that every decision is something the real game accepts.
 */
import { describe, expect, it } from 'vitest';
import {
  apply,
  buildPosition,
  createGame,
  genPseudo,
  makeConfig,
  otherSide,
  parseSq,
  pieceAt,
  seedFromInt,
  type Action,
  type Move,
} from '../src/index.js';
import {
  MATE,
  SearchPos,
  Searcher,
  botView,
  decide,
  evaluate,
  moveCode,
  type BotLevelId,
} from '../src/bot/index.js';
import { BOT_LEVELS, botLevel } from '../src/index.js';
import { cardGame, give } from './helpers/cards.js';
import { PERFT } from './helpers/positions.js';
import { playBotGame } from './helpers/botgames.js';

const pure = (fen: string) => createGame(makeConfig('pure'), seedFromInt(1), { fen });
const sqs = (m: Move | null) => (m ? `${sq(m.from)}${sq(m.to)}` : '-');
const sq = (n: number) => `${'abcdefgh'[n % 8]}${Math.floor(n / 8) + 1}`;

function best(fen: string, depth: number) {
  const s = pure(fen);
  return new Searcher(16).search(SearchPos.fromState(s), { depth });
}

/** Colour-flipped FEN: same position with White and Black swapped. */
function flipFen(fen: string): string {
  const [place, stm, castle, ep, half, full] = fen.split(' ');
  const swap = (ch: string) => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase());
  const rows = place!
    .split('/')
    .reverse()
    .map((r) => [...r].map(swap).join(''));
  const c = castle === '-' ? '-' : [...castle!].map(swap).join('');
  const e = ep === '-' ? '-' : `${ep![0]}${9 - Number(ep![1])}`;
  return `${rows.join('/')} ${stm === 'w' ? 'b' : 'w'} ${c} ${e} ${half ?? 0} ${full ?? 1}`;
}

describe('bot search (M9)', () => {
  it('finds mate in one and mate in two', () => {
    const m1 = best('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 3);
    expect(sqs(m1.best)).toBe('d1d8');
    expect(m1.score).toBe(MATE - 1);
    // rook ladder: 1.Rb7 (or Ra7) Kg8 2.R8#
    const m2 = best('7k/8/8/8/8/8/1R6/R5K1 w - - 0 1', 5);
    expect(m2.score).toBe(MATE - 3);
    expect(['b2b7', 'a1a7']).toContain(sqs(m2.best));
  });

  it('wins material with a fork and keeps out of stalemate', () => {
    const fork = best('r3k3/pp6/8/1N6/8/8/PP6/4K3 w - - 0 1', 5);
    expect(sqs(fork.best)).toBe('b5c7');
    expect(fork.score).toBeGreaterThan(150);
    // Qf7 would stalemate; every other queen move keeps a winning game
    const s = pure('7k/8/6Q1/8/8/8/8/K7 w - - 0 1');
    const r = new Searcher(16).search(SearchPos.fromState(s), { depth: 5 });
    expect(sqs(r.best)).not.toBe('g6f7');
    expect(r.score).toBeGreaterThan(600);
  });

  it('keeps hash and eval incremental: make/unmake match a fresh build and perft counts', () => {
    for (const { name, fen, counts } of PERFT) {
      const s = pure(fen);
      const sp = SearchPos.fromState(s);
      const depth = name === 'kiwipete' || name === 'pos4' ? 3 : 2;
      const snap = () => [sp.lo, sp.hi, sp.plo, sp.mg[0], sp.mg[1], sp.eg[0], sp.eg[1], sp.phase].join();
      const fresh = () => {
        const f = new SearchPos(sp.pos, sp.stm, sp.halfmove);
        return [f.lo, f.hi, f.plo, f.mg[0], f.mg[1], f.eg[0], f.eg[1], f.phase].join();
      };
      let mismatches = 0;
      const walk = (d: number): number => {
        if (snap() !== fresh()) mismatches++;
        if (d === 0) return 1;
        let n = 0;
        const before = snap();
        for (const m of sp.pseudo()) {
          if (!sp.make(m)) continue;
          n += walk(d - 1);
          sp.unmake();
          if (snap() !== before) mismatches++;
        }
        return n;
      };
      expect(walk(depth), name).toBe(counts[depth - 1]);
      expect(mismatches, name).toBe(0);
    }
  });

  it('evaluates colour-flipped positions the same for the side to move', () => {
    const fens = [
      ...PERFT.map((p) => p.fen),
      'r1bqk2r/pp2bppp/2n1pn2/3p4/2PP4/2N2N2/PP3PPP/R1BQKB1R w KQkq - 0 7',
      '8/5k2/3p4/1p1Pp2p/pP2Pp1P/P4P1K/8/8 b - - 0 1',
      '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
    ];
    for (const fen of fens) {
      const a = evaluate(SearchPos.fromState(pure(fen)));
      const b = evaluate(SearchPos.fromState(pure(flipFen(fen))));
      expect(b, fen).toBe(a);
    }
  });
});

describe('bot decisions (M9)', () => {
  it('levels run from Beginner to Grandmaster with rising strength', () => {
    expect(BOT_LEVELS.map((l) => l.id)).toEqual([
      'beginner',
      'casual',
      'club',
      'expert',
      'master',
      'grandmaster',
    ]);
    for (let i = 1; i < BOT_LEVELS.length; i++)
      expect(BOT_LEVELS[i]!.elo).toBeGreaterThan(BOT_LEVELS[i - 1]!.elo);
    expect(botLevel('nope').id).toBe('club');
  });

  it('plays a card when it wins material, with a legal target', () => {
    // Black's knight on d5 hangs to Assassinate-style ATK-R01 (undefended knight or bishop)
    const s = cardGame({ fen: 'r3k3/pppp4/8/3n4/8/8/PPPP4/R3K3 w - - 0 1' });
    give(s, 0, 'ATK-R01');
    const d = decide(botView(s, 0, 3), 0, { level: 'club', seed: 3 });
    expect(d?.action.t).toBe('PLAY_CARD');
    const r = apply(s, 0, d!.action);
    expect(r.ok).toBe(true);
    if (r.ok) expect(pieceAt(r.state, 0, parseSq('d5'))).toBeUndefined();
  });

  it('answers a draw offer by the position', () => {
    const offer = (fen: string) => {
      const r = apply(pure(fen), 0, { t: 'OFFER_DRAW' });
      if (!r.ok) throw new Error(r.error);
      return r.state;
    };
    // Black (the bot) is a queen down: take the draw; a queen up: play on
    const worse = offer('4k3/pppp4/8/8/8/8/PPPP4/3QK3 w - - 0 1');
    const better = offer('3qk3/pppp4/8/8/8/8/PPPP4/4K3 w - - 0 1');
    expect(decide(botView(worse, 1), 1, { level: 'expert' })?.action.t).toBe('ACCEPT_DRAW');
    expect(decide(botView(better, 1), 1, { level: 'expert' })?.action.t).toBe('DECLINE_DRAW');
  });

  it('only ever sees its own view: hidden hands, set cards and the RNG change nothing', () => {
    const a = cardGame({
      hands: [
        ['ATK-C01', 'EFF-C01'],
        ['ATK-R01', 'CHS-C01'],
      ],
    });
    const b = cardGame({
      hands: [
        ['ATK-C01', 'EFF-C01'],
        ['ATK-E05', 'ATK-L01'],
      ],
      seed: 99,
    });
    // a Trap set on different squares, different cards, different instance ids
    a.players[1].faceDown.push({ iid: 900, id: 'TRP-C01', born: 0, n: -1, sq: parseSq('e4'), board: 0 });
    b.players[1].faceDown.push({ iid: 777, id: 'CTR-C01', born: 0, n: -1 });
    expect(JSON.stringify(botView(a, 0, 5))).toBe(JSON.stringify(botView(b, 0, 5)));
    const da = decide(botView(a, 0, 5), 0, { level: 'club', seed: 5 });
    const db = decide(botView(b, 0, 5), 0, { level: 'club', seed: 5 });
    expect(da).toEqual(db);
  });

  it('takes a better wheel card into a full hand and rerolls a Common', () => {
    const s = cardGame({ hands: [['ATK-C01', 'ATK-C02', 'ATK-C03'], []] });
    const pl = s.players[0];
    pl.pendingWheel = [
      { card: { iid: s.nextId++, id: 'ATK-L01', got: 0 }, rarity: 'legendary', wedge: 0, wheel: 'normal' },
    ];
    const d = decide(botView(s, 0), 0, { level: 'club' });
    expect(d?.action).toMatchObject({ t: 'WHEEL_CHOICE', choice: 'swap' });
    expect(apply(s, 0, d!.action).ok).toBe(true);
    pl.hand = [];
    pl.pendingWheel = [
      {
        card: { iid: s.nextId++, id: 'ATK-C04', got: 0 },
        rarity: 'common',
        wedge: 0,
        wheel: 'normal',
        canReroll: true,
      },
    ];
    expect(decide(botView(s, 0), 0, { level: 'club' })?.action).toEqual({
      t: 'WHEEL_CHOICE',
      choice: 'reroll',
    });
  });

  it('every decision in short card games is accepted by the real game', () => {
    const levels: [BotLevelId, BotLevelId][] = [
      ['casual', 'club'],
      ['beginner', 'casual'],
      ['club', 'beginner'],
    ];
    (['normal', 'chaos', 'blitz'] as const).forEach((mode, i) => {
      const rep = playBotGame({
        mode,
        levels: levels[i]!,
        seed: 40 + i,
        maxDecisions: 90,
        config: { wheelEvery: 1 },
      });
      expect(rep.rejected, mode).toEqual([]);
      expect(rep.stuck, mode).toEqual([]);
      expect(rep.decisions).toBeGreaterThan(20);
      expect(rep.cardsTried, mode).toBeGreaterThan(0);
      expect(rep.cardRejects).toBeLessThanOrEqual(Math.max(1, rep.cardsTried * 0.05));
    });
  });

  it('decides only for the side whose turn it is (and answers offers either way)', () => {
    const s = pure('4k3/8/8/8/8/8/8/R3K3 w - - 0 1');
    expect(decide(botView(s, 1), 1, { level: 'club' })).toBeNull();
    expect(decide(botView(s, 0), 0, { level: 'club' })?.action.t).toBe('MOVE');
    expect(otherSide(0)).toBe(1);
  });
});

describe('bot and No Limits (M10)', () => {
  /** Three No Limits a side on an open board: well over a hundred dashes to choose from. */
  const CROWDED = 'r4rk1/pp3ppp/2l1l3/8/8/2LLL3/PP3PPP/R4RK1 w - - 0 1';
  /** No Limits on d3 next to a black knight on e4: one-step, seventh-step and double strikes. */
  const KNIGHTS = 'r2q1rk1/ppp2ppp/2nb1n2/4p3/4n3/2NL1N2/PPPP1PPP/R1BQ1RK1 w - - 0 1';

  it('the capture search lists strikes only: exactly the full list, filtered', () => {
    for (const fen of [CROWDED, KNIGHTS]) {
      const pos = buildPosition(pure(fen), 0);
      for (const side of [0, 1] as const) {
        const all = genPseudo(pos, side);
        const keep = (f: (m: Move) => boolean) => all.filter((m) => !m.path || f(m));
        expect(genPseudo(pos, side, 'strikes')).toEqual(keep((m) => m.cap !== undefined));
        expect(genPseudo(pos, side, 'near')).toEqual(
          keep((m) => m.cap !== undefined && m.path!.length === 1),
        );
      }
    }
    const ms = genPseudo(buildPosition(pure(KNIGHTS), 0), 0);
    expect(ms.some((m) => m.cap !== undefined && m.path?.length === 1)).toBe(true);
    expect(ms.some((m) => m.cap !== undefined && m.cap1 === undefined && m.path?.length === 7)).toBe(true);
    expect(ms.some((m) => m.cap !== undefined && m.cap1 !== undefined)).toBe(true);
  });

  it('Club and Expert decide a crowded board in a modest number of nodes', () => {
    // Before the M10 search fixes this took 700 000+ nodes at Club depth (and a minute of play).
    for (const id of ['club', 'expert'] as const) {
      const L = botLevel(id);
      const r = new Searcher(16).search(SearchPos.fromState(pure(CROWDED)), {
        depth: L.depth,
        scoreAll: true,
        scoreMargin: 2 * L.noise,
      });
      expect(r.depth, id).toBe(L.depth);
      expect(r.nodes, id).toBeLessThan(250_000);
    }
  });

  it('a node cap keeps the root scores of the last depth it finished', () => {
    const run = (limits: { depth: number; nodes?: number }) =>
      new Searcher(16).search(SearchPos.fromState(pure(CROWDED)), {
        ...limits,
        scoreAll: true,
        scoreMargin: 90,
      });
    const two = run({ depth: 2 });
    const cut = run({ depth: 3, nodes: two.nodes * 2 + 1 });
    expect(cut.depth).toBe(2);
    expect(cut.nodes).toBeGreaterThan(two.nodes * 2);
    const scores = (r: typeof two) => new Map(r.root.map((rm) => [moveCode(rm.move), rm.score]));
    expect(scores(cut)).toEqual(scores(two));
    expect(cut.best && moveCode(cut.best)).toBe(two.best && moveCode(two.best));
  });

  it('with a clock, a fixed-depth level stops in time and plays from the last depth it finished', () => {
    const s = pure(CROWDED);
    let t = 0;
    // a clock that runs 25 ms per look: the Expert search (depth 4) can't finish in 2 s
    const d = decide(botView(s, 0, 9), 0, { level: 'expert', seed: 9, maxMs: 2000, now: () => (t += 25) });
    expect(d?.note).toMatch(/^depth [1-3],/);
    expect(apply(s, 0, d!.action).ok).toBe(true);
  });

  it('never burns out its own No Limits while anything else can move', () => {
    let s = cardGame({ fen: '7k/p7/8/8/3L4/8/7P/K7 w - - 0 1' });
    const run = (a: Action) => {
      const r = apply(s, s.turn.side, a);
      if (!r.ok) throw new Error(r.error);
      s = r.state;
    };
    // three turns of dashing in a row (a step up or down), Black shuffling its king
    for (const [from, to, k] of [
      ['d4', 'd5', 'h8g8'],
      ['d5', 'd4', 'g8h8'],
      ['d4', 'd5', 'h8g8'],
    ] as const) {
      run({ t: 'DASH', from: parseSq(from), path: [parseSq(to)] });
      run({ t: 'MOVE', from: parseSq(k.slice(0, 2)), to: parseSq(k.slice(2)) });
    }
    // red hot: a 4th dash in a row would hand it to Black, so every level moves something else
    for (const level of ['casual', 'club', 'expert'] as const) {
      const d = decide(botView(s, 0, 5), 0, { level, seed: 5 });
      expect(d?.action.t, level).toBe('MOVE');
      expect(apply(s, 0, d!.action).ok, level).toBe(true);
    }
  });
});
