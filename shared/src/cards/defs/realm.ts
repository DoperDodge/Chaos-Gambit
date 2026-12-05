/** REALM (11): sub-boards and rule-worlds (§7.7). */
import { emptyBoard, getPiece, liftPiece, placePiece, rankOf } from '../../engine/board.js';
import { registerEffectKind } from '../../engine/kinds.js';
import { attacks, buildPosition } from '../../engine/movegen.js';
import { createEffect } from '../../engine/ops/effects.js';
import { banish, emptyInFirstRanks, transform, vanish } from '../../engine/ops/pieces.js';
import { addPlayerStatus } from '../../engine/ops/player.js';
import { rngPick, rngShuffle } from '../../engine/rng.js';
import type { RngState } from '../../engine/rng.js';
import type { GameState, Piece, PieceRecord, PieceType, Side } from '../../engine/types.js';
import { otherSide } from '../../engine/types.js';
import { defineCard } from '../catalog.js';
import { enterRealm, monsterMove, registerRealmKind, type RealmSpec } from '../realms.js';
import type { ResolveCtx } from '../types.js';
import { freeCard } from '../wheel.js';
import { anim, enemyPieces, ownPieces, pc, T } from './helpers.js';

/** Ranks of a side counted from its own back rank (0..h-1). */
function ranksFor(side: Side, rel: number[], h: number): number[] {
  return rel.map((r) => (side === 0 ? r : h - 1 - r));
}

/** Can `attackers` capture `sq` on a fresh w x h board? (Used for fair realm setups.) */
function attackedOnFresh(
  s: GameState,
  w: number,
  h: number,
  placed: { p: { id: number; type: PieceType; color: Side; ctrl: Side | 2 }; sq: number }[],
  sq: number,
): boolean {
  const tmp: GameState = { ...s, boards: [s.boards[0]!, emptyBoard(w, h)], pieces: [], effects: [] };
  tmp.pieces = placed.map(({ p, sq: at }, i) => ({
    id: p.id || -1 - i,
    type: p.type,
    baseType: p.type,
    color: p.color,
    ctrl: p.ctrl,
    board: 1,
    sq: at,
    moved: true,
    origin: at,
    st: [],
  }));
  for (const q of tmp.pieces) tmp.boards[1]!.cells[q.sq] = q.id;
  const pos = buildPosition(tmp, 1);
  return pos.pieces.some((pp) => attacks(pos, pp, sq));
}

interface Fighter {
  id: number;
  type: PieceType;
  color: Side;
  ctrl: Side | 2;
}

/**
 * Random fair placement: the caster's side on its near ranks (pawns on its 2nd rank), the other
 * side on the far ranks, on squares the caster cannot hit with its first move when possible.
 */
function placeSides(
  rng: RngState,
  s: GameState,
  w: number,
  h: number,
  caster: Side,
  mine: Fighter[],
  theirs: Fighter[],
): { mine: number[]; theirs: number[] } {
  const near = ranksFor(caster, h >= 8 ? [0, 1] : [0], h);
  const far = ranksFor(caster, h >= 8 ? [h - 2, h - 1] : [h - 1], h);
  const myPawnRank = ranksFor(caster, [1], h)[0]!;
  const theirPawnRank = ranksFor(caster, [h - 2], h)[0]!;
  let best: { mine: number[]; theirs: number[] } | null = null;
  for (let attempt = 0; attempt < 25; attempt++) {
    const taken = new Set<number>();
    const pickSq = (ranks: number[]) => {
      const cands: number[] = [];
      for (let sq = 0; sq < w * h; sq++) if (ranks.includes(rankOf(w, sq)) && !taken.has(sq)) cands.push(sq);
      const sq = rngShuffle(rng, cands)[0]!;
      taken.add(sq);
      return sq;
    };
    const ms = mine.map((f) => pickSq(f.type === 'P' ? [myPawnRank] : near));
    const placed = mine.map((p, i) => ({ p, sq: ms[i]! }));
    const ts: number[] = [];
    let fair = true;
    for (const f of theirs) {
      const ranks = f.type === 'P' ? [theirPawnRank] : far;
      const cands: number[] = [];
      for (let sq = 0; sq < w * h; sq++) if (ranks.includes(rankOf(w, sq)) && !taken.has(sq)) cands.push(sq);
      const safe = cands.filter((sq) => !attackedOnFresh(s, w, h, placed, sq));
      const pool = safe.length ? safe : cands;
      if (!safe.length) fair = false;
      const sq = rngShuffle(rng, pool)[0]!;
      taken.add(sq);
      ts.push(sq);
    }
    best = { mine: ms, theirs: ts };
    if (fair) break;
  }
  return best!;
}

/** Enter a realm borrowing `mine` vs `theirs` (main-board pieces) with a fair random layout. */
function duel(
  rc: ResolveCtx,
  kind: string,
  w: number,
  h: number,
  turns: number,
  mine: Piece[],
  theirs: Piece[],
  extra: Partial<RealmSpec> = {},
): void {
  const at = placeSides(rc.s.rng, rc.s, w, h, rc.me, mine, theirs);
  enterRealm(rc.ctx, {
    card: rc.src,
    kind,
    caster: rc.me,
    w,
    h,
    turns,
    borrow: [
      ...mine.map((p, i) => ({ pid: p.id, sq: at.mine[i]! })),
      ...theirs.map((p, i) => ({ pid: p.id, sq: at.theirs[i]! })),
    ],
    ...extra,
  });
}

const sample = <T>(rng: RngState, arr: readonly T[], n: number) => rngShuffle(rng, arr).slice(0, n);

// =============================================================================== RARE (4)

// RLM-R01 Skirmish
registerRealmKind({ k: 'skirmish', name: 'Skirmish' });
defineCard({
  id: 'RLM-R01',
  icon: '⚔️',
  placement: 'instant',
  long: 'A one-on-one duel on a 4×4 board for 4 of your turns (you move first). Whoever is captured is destroyed; if nobody falls, both return to their squares.',
  targets: [
    T.own((_c, p) => p.type === 'N' || p.type === 'B' || p.type === 'R', { prompt: 'Choose your champion.' }),
  ],
  canPlay: (c) =>
    enemyPieces(c, (p) => p.type !== 'P' && p.type !== 'K').length
      ? true
      : 'The enemy has no non-pawn piece.',
  resolve(rc, picks) {
    const mine = pc(rc, picks, 0);
    const same = enemyPieces(rc, (p) => p.type === mine.type);
    const pool = same.length ? same : enemyPieces(rc, (p) => p.type !== 'P' && p.type !== 'K');
    duel(rc, 'skirmish', 4, 4, 4, [mine], [rngPick(rc.s.rng, pool)]);
  },
  anim: anim('realm.rare', '⚔️'),
  tags: ['subboard', 'random'],
});

// RLM-R02 Pawn Brawl
registerRealmKind({ k: 'pawnBrawl', name: 'Pawn Brawl' });
defineCard({
  id: 'RLM-R02',
  icon: '🥊',
  placement: 'instant',
  long: 'Up to 3 random pawns a side brawl on a 6×6 board for 5 of your turns (no promotion inside). Survivors return.',
  targets: [],
  canPlay: (c) =>
    ownPieces(c, (p) => p.type === 'P').length && enemyPieces(c, (p) => p.type === 'P').length
      ? true
      : 'Both sides need pawns.',
  resolve(rc) {
    const rng = rc.s.rng;
    const mine = sample(
      rng,
      ownPieces(rc, (p) => p.type === 'P'),
      3,
    );
    const theirs = sample(
      rng,
      enemyPieces(rc, (p) => p.type === 'P'),
      3,
    );
    duel(rc, 'pawnBrawl', 6, 6, 5, mine, theirs);
  },
  tags: ['subboard', 'random'],
});

// RLM-R03 Pocket Dimension
defineCard({
  id: 'RLM-R03',
  icon: '🌌',
  placement: 'instant',
  targets: [T.own(undefined, { prompt: 'Choose a piece to hide in the pocket dimension.' })],
  resolve: (rc, picks) => void banish(rc.ctx, pc(rc, picks, 0), 4, rc.me, rc.src),
  wild: false,
});

// RLM-R04 Ceasefire
registerEffectKind({
  k: 'ceasefire',
  name: 'Ceasefire',
  icon: '🕊️',
  rule(_e, rules) {
    rules.ceasefire = true;
  },
});
defineCard({
  id: 'RLM-R04',
  icon: '🕊️',
  placement: 'persistent',
  long: 'Nobody can capture with a chess move for 2 rounds (cards can still destroy pieces). Checks still count.',
  targets: [],
  resolve: (rc) =>
    void createEffect(rc.ctx, { k: 'ceasefire', owner: rc.me, src: rc.src, n: 2, tick: 'round' }),
});

// =============================================================================== EPIC (4)

// RLM-E01 Cavalry Clash
registerRealmKind({ k: 'cavalry', name: 'Cavalry Clash' });
defineCard({
  id: 'RLM-E01',
  icon: '🐎',
  placement: 'instant',
  targets: [],
  canPlay: (c) =>
    ownPieces(c, (p) => p.type === 'N').length && enemyPieces(c, (p) => p.type === 'N').length
      ? true
      : 'Both sides need a knight.',
  resolve(rc) {
    const rng = rc.s.rng;
    duel(
      rc,
      'cavalry',
      8,
      8,
      6,
      sample(
        rng,
        ownPieces(rc, (p) => p.type === 'N'),
        2,
      ),
      sample(
        rng,
        enemyPieces(rc, (p) => p.type === 'N'),
        2,
      ),
    );
  },
  anim: anim('realm.epic', '🐎', { bespoke: 'cavalryClash' }),
  tags: ['subboard', 'random'],
});

// RLM-E02 Underworld Duel
const fallen = (s: GameState, side: Side) => s.players[side].captured.filter((r) => r.type !== 'K');
registerRealmKind({
  k: 'underworld',
  name: 'Underworld Duel',
  onExit(ctx, r, survivors) {
    // Survivors are revived onto the main board in their owner's first two ranks.
    for (const p of survivors) {
      const opts = emptyInFirstRanks(ctx, p.color, 2);
      if (!opts.length) {
        vanish(ctx, p, r.card);
        continue;
      }
      const to = rngPick(ctx.s.rng, opts);
      liftPiece(ctx.s, p);
      placePiece(ctx.s, p, 0, to);
      ctx.log.emit({ t: 'PIECE_RETURNED', board: 0, pid: p.id, sq: to, src: r.card });
    }
  },
});
defineCard({
  id: 'RLM-E02',
  icon: '💀',
  placement: 'instant',
  long: 'Up to 3 random captured pieces a side rise for a duel on an 8×8 board (6 of your turns). Survivors come back to the main board in their owner’s first two ranks.',
  targets: [],
  canPlay: (c) =>
    fallen(c.s, c.me).length >= 2 && fallen(c.s, c.enemy).length >= 2
      ? true
      : 'Each side needs 2 captured pieces.',
  resolve(rc) {
    const rng = rc.s.rng;
    const pickRecs = (side: Side) => sample(rng, fallen(rc.s, side), 3);
    const mineRecs = pickRecs(rc.me);
    const theirRecs = pickRecs(rc.enemy);
    const toFighter = (r: PieceRecord): Fighter => ({ id: 0, type: r.type, color: r.color, ctrl: r.color });
    const at = placeSides(rng, rc.s, 8, 8, rc.me, mineRecs.map(toFighter), theirRecs.map(toFighter));
    for (const side of [rc.me, rc.enemy] as const) {
      const used = side === rc.me ? mineRecs : theirRecs;
      rc.s.players[side].captured = rc.s.players[side].captured.filter((r) => !used.includes(r));
    }
    enterRealm(rc.ctx, {
      card: rc.src,
      kind: 'underworld',
      caster: rc.me,
      w: 8,
      h: 8,
      turns: 6,
      borrow: [],
      create: [
        ...mineRecs.map((r, i) => ({ type: r.type, color: r.color, ctrl: r.color, sq: at.mine[i]! })),
        ...theirRecs.map((r, i) => ({ type: r.type, color: r.color, ctrl: r.color, sq: at.theirs[i]! })),
      ],
    });
  },
  anim: anim('realm.epic', '💀', { bespoke: 'underworldDuel' }),
  tags: ['subboard', 'random'],
});

// RLM-E03 Gladiator Pit
const minors = (c: { s: GameState; enemy: Side }) => enemyPieces(c, (p) => p.type === 'N' || p.type === 'B');
registerRealmKind({ k: 'gladiator', name: 'Gladiator Pit' });
defineCard({
  id: 'RLM-E03',
  icon: '🏛️',
  placement: 'instant',
  targets: [
    T.own((_c, p) => p.type === 'R' || p.type === 'Q', { prompt: 'Choose your gladiator (rook or queen).' }),
  ],
  canPlay: (c) => (minors(c).length >= 2 ? true : 'The enemy needs 2 knights or bishops.'),
  resolve(rc, picks) {
    duel(rc, 'gladiator', 8, 8, 5, [pc(rc, picks, 0)], sample(rc.s.rng, minors(rc), 2));
  },
  tags: ['subboard', 'random'],
});

// RLM-E04 Great Divide
registerEffectKind({
  k: 'divide',
  name: 'Great Divide',
  icon: '🏞️',
  rule(_e, rules) {
    rules.divide = true;
  },
});
defineCard({
  id: 'RLM-E04',
  icon: '🏞️',
  placement: 'persistent',
  long: 'For 3 rounds nothing but knights can cross between the d- and e-files (moves and captures alike).',
  targets: [],
  resolve: (rc) => void createEffect(rc.ctx, { k: 'divide', owner: rc.me, src: rc.src, n: 3, tick: 'round' }),
});

// =============================================================================== LEGENDARY (3)

// RLM-L01 Ambush (anchor §8.6)
registerRealmKind({
  k: 'ambush',
  name: 'Ambush',
  checkEnd(ctx, r) {
    const target = r.d.target as number;
    const p = getPiece(ctx.s, target);
    return !p || p.board !== r.board ? 'target slain' : null;
  },
});

function trioOk(c: { s: GameState; me: Side }): boolean {
  const mine = ownPieces(c);
  const nonPawn = mine.filter((p) => p.type !== 'P').length;
  const pawns = mine.length - nonPawn;
  return nonPawn >= 3 || (nonPawn >= 2 && pawns >= 1);
}

/** Up to `n` random non-king pieces of `side`, at most one pawn. */
function squad(c: { s: GameState; me: Side }, rng: RngState, n: number): Piece[] {
  const out: Piece[] = [];
  let pawns = 0;
  for (const p of rngShuffle(rng, ownPieces(c))) {
    if (out.length === n) break;
    if (p.type === 'P') {
      if (pawns >= 1) continue;
      pawns++;
    }
    out.push(p);
  }
  return out;
}

defineCard({
  id: 'RLM-L01',
  icon: '🗡️',
  placement: 'instant',
  long: 'A random enemy non-pawn piece (E) faces 3 random pieces of yours (at most 1 pawn) on a blank 8×8 board. You control your trio and move first; the opponent controls E. It ends when E falls, your trio falls, or after your 7th turn (no reply to it). Survivors return to their squares; the fallen are gone. Then you make your normal move — a lost piece can expose your king.',
  targets: [],
  canPlay(c) {
    if (enemyPieces(c, (p) => p.type !== 'P' && p.type !== 'K').length === 0)
      return 'The enemy has no non-pawn piece.';
    if (!trioOk(c)) return 'You need 3 pieces (at most 1 pawn).';
    return true;
  },
  resolve(rc) {
    const rng = rc.s.rng;
    const e = rngShuffle(
      rng,
      enemyPieces(rc, (p) => p.type !== 'P' && p.type !== 'K'),
    )[0]!;
    const trio = squad(rc, rng, 3);
    duel(rc, 'ambush', 8, 8, 7, trio, [e], { d: { target: e.id, trio: trio.map((p) => p.id) } });
  },
  anim: anim('realm.legendary', '🗡️', { bespoke: 'ambush' }),
  tags: ['subboard', 'random'],
});

// RLM-L02 Chrono Bubble
defineCard({
  id: 'RLM-L02',
  icon: '⏳',
  placement: 'instant',
  long: 'On each of your next 3 turns you get a second move after your normal one (it cannot capture).',
  targets: [],
  resolve: (rc) =>
    void addPlayerStatus(rc.ctx, rc.me, 'chronoBubble', { n: 3, tick: 'po', by: rc.me, src: rc.src }),
  anim: anim('realm.legendary', '⏳', { bespoke: 'chronoBubble' }),
});

// RLM-L03 Dragon's Lair
registerRealmKind({
  k: 'dragon',
  name: "Dragon's Lair",
  checkEnd(ctx, r) {
    const id = r.d.dragon as number;
    const d = getPiece(ctx.s, id);
    return !d || d.board !== r.board ? 'dragon slain' : null;
  },
  aiMove: (ctx, r) => monsterMove(ctx, r),
  afterExit(ctx, r, reason) {
    if (reason !== 'dragon slain') return;
    const slayer = getPiece(ctx.s, r.d.lastPid as number);
    if (slayer && slayer.board === 0 && slayer.sq >= 0) transform(ctx, slayer, 'Q', null, r.caster, r.card);
    freeCard(ctx, r.caster, 'epic', r.card);
  },
});
defineCard({
  id: 'RLM-L03',
  icon: '🐉',
  placement: 'instant',
  long: 'Four of your pieces (at most 1 pawn) face a neutral Dragon (queen + knight moves) on an 8×8 board for 8 of your turns. The Dragon takes the most valuable piece it can, otherwise closes in. Slay it and the slayer becomes a permanent Queen and you gain a free Epic card. Survivors return.',
  targets: [],
  canPlay: (c) => (ownPieces(c).length >= 1 ? true : 'You have no pieces.'),
  resolve(rc) {
    const rng = rc.s.rng;
    const four = squad(rc, rng, 4);
    const dragon: Fighter = { id: 0, type: 'D', color: otherSide(rc.me), ctrl: 2 };
    const at = placeSides(rng, rc.s, 8, 8, rc.me, four, [dragon]);
    enterRealm(rc.ctx, {
      card: rc.src,
      kind: 'dragon',
      caster: rc.me,
      w: 8,
      h: 8,
      turns: 8,
      borrow: four.map((p, i) => ({ pid: p.id, sq: at.mine[i]! })),
      create: [{ type: 'D', color: otherSide(rc.me), ctrl: 2, sq: at.theirs[0]! }],
      ai: true,
    });
    const r = rc.s.realm;
    if (r) r.d = { ...r.d, dragon: (r.d.created as number[])[0]! };
  },
  anim: anim('realm.legendary', '🐉', { bespoke: 'dragonsLair' }),
  tags: ['subboard', 'random', 'hazard'],
});
