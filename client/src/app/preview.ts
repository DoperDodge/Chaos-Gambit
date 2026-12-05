/**
 * Codex animation previews (§10.7): a short scripted demo for any card. Pure engine code (no DOM)
 * so `tools/preview.test.ts` can check all 253 cards.
 *
 * The card goes into the hand of the side to move in the first test position where it has a legal
 * play, and is played on its first target sequence. A face-down card is then shown doing its job
 * when a small, targeted search finds a way: a Trap gets an enemy move that springs it, a Counter an
 * enemy card it cancels. Otherwise the preview ends with the card set face-down. No Limits (M10)
 * is shown running: summoned in its own position, then its showiest dash.
 */
import {
  addStatus,
  allCards,
  apply,
  buildPosition,
  cardDef,
  cloneState,
  createGame,
  enumerateSequences,
  EventLog,
  genLegal,
  legalMovesFor,
  makeConfig,
  moveAction,
  NO_LIMITS_ID,
  otherSide,
  parseSq,
  playCtx,
  seedFromInt,
  type Action,
  type CardDef,
  type GameState,
  type Move,
  type Pick,
  type PieceType,
  type Side,
} from '@cg/shared';

export interface PreviewPosition {
  fen?: string;
  /** Captured pieces, Frozen/Marked pieces, face-down cards and a spare card on both sides. */
  rich?: boolean;
  /** Moves to play first (history for Time Rewind, Take Back...). */
  moves?: string[];
}

/** Tried in order until the card is playable. The e2e card sweep uses the same list (devtools). */
export const PREVIEW_POSITIONS: readonly PreviewPosition[] = [
  { fen: 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 1' },
  {},
  // pawns on d5/a6, a pincered e5 pawn; captured pieces, statuses, face-down cards on both sides
  { fen: 'r1bq1rk1/1p3ppp/P1np1n2/2pPpN2/2B1P3/2N5/1PP2PPP/R1BQ1RK1 w - - 0 1', rich: true },
  // history for Time Rewind, Take Back, Gravity Crush; an undefended bishop on c5
  { moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'd2d3', 'g8f6'] },
  // queens traded off (Coronation Rite needs an empty throne)
  { fen: 'r1b1k2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1B1K2R w KQkq - 0 1' },
];

/**
 * No Limits' demo (M10): a black knight has landed on e4, diagonal to where No Limits arrives (d3),
 * so its dash can strike on the first step and again on the seventh.
 */
export const DASH_POSITION: PreviewPosition = {
  fen: 'r2q1rk1/ppp2ppp/2nb1n2/4p3/4n3/2N2N2/PPPP1PPP/R1BQ1RK1 w - - 0 1',
};

/** A fresh game in `pos` (fixed seed, no wheel, no redraw), or an error string. */
export function previewStart(pos: PreviewPosition, seed = 7): GameState | string {
  let s = createGame(makeConfig('normal', { wheelEvery: 0, redrawEvery: 0 }), seedFromInt(seed), {
    ...(pos.fen ? { fen: pos.fen } : {}),
  });
  for (const m of pos.moves ?? []) {
    const r = apply(s, s.turn.side, { t: 'MOVE', from: parseSq(m.slice(0, 2)), to: parseSq(m.slice(2, 4)) });
    if (!r.ok) return `${m}: ${r.error}`;
    s = r.state;
  }
  if (pos.rich) enrich(s);
  return s;
}

/** Give both sides a history: captures, statuses, a face-down card, a spare card in hand. */
export function enrich(s: GameState): void {
  const ctx = { s, log: new EventLog() };
  for (const side of [0, 1] as const)
    for (const type of ['Q', 'N', 'B', 'R', 'P'] as PieceType[])
      s.players[side].captured.push({
        id: s.nextId++,
        type,
        color: side,
        origin: 0,
        fate: 'captured',
        seq: 0,
      });
  const at = (name: string) => s.pieces.find((p) => p.board === 0 && p.sq === parseSq(name));
  const mark = (name: string, k: 'frozen' | 'marked', by: Side) => {
    const p = at(name);
    if (p) addStatus(ctx, p, k, { n: 3, by, force: true });
  };
  mark('f6', 'marked', 0);
  mark('c6', 'frozen', 0);
  mark('f3', 'frozen', 1);
  mark('c3', 'marked', 1);
  s.players[1].faceDown.push({ iid: s.nextId++, id: 'CTR-C01', born: 0, n: -1 });
  s.players[0].faceDown.push({ iid: s.nextId++, id: 'CTR-C01', born: 0, n: -1 });
  s.players[0].hand.push({ iid: s.nextId++, id: 'EFF-C01', got: 0 });
  s.players[1].hand.push({ iid: s.nextId++, id: 'EFF-C01', got: 0 });
}

export type PreviewOutcome = 'played' | 'set' | 'sprung' | 'cancelled' | 'dashed';

export interface PreviewStep {
  actor: Side;
  action: Action;
}

export interface PreviewScript {
  id: string;
  /** The position before the first step, with the card already in `side`'s hand. */
  start: GameState;
  /** The card's owner; the preview is shown from this side. */
  side: Side;
  steps: PreviewStep[];
  outcome: PreviewOutcome;
}

/** Squares and pieces a pick sequence touches (to aim the trap search). */
function pickedSquares(s: GameState, picks: Pick[]): { sqs: number[]; pids: number[] } {
  const sqs: number[] = [];
  const pids: number[] = [];
  for (const p of picks) {
    if (p.k === 'sq' || p.k === 'area') sqs.push(p.sq);
    else if (p.k === 'squares') sqs.push(...p.sqs);
    else if (p.k === 'piece') {
      pids.push(p.id);
      const pc = s.pieces.find((x) => x.id === p.id);
      if (pc) sqs.push(pc.sq);
    }
  }
  return { sqs, pids };
}

/**
 * Work budget in engine `apply` calls (each well under a millisecond on desktop): a preview opens
 * at once, and a card whose trigger is not found in time just shows being set.
 */
const BUDGET = 400;

interface Search {
  left: number;
}

function tryApply(w: Search, s: GameState, actor: Side, a: Action) {
  w.left--;
  return apply(s, actor, a);
}

/** Own quiet moves that leave the picture alone: pawn moves first, away from the picked squares. */
function quietMoves(s: GameState, side: Side, avoid: number[]): Move[] {
  const pos = buildPosition(s, 0);
  const typeOf = new Map(pos.pieces.map((p) => [p.id, p.type] as const));
  const far = (m: Move) => Math.min(...avoid.map((q) => Math.abs((q % 8) - (m.from % 8))), 8);
  return legalMovesFor(s, side)
    .filter(
      (m) => m.cap === undefined && !m.promo && !m.castle && !avoid.includes(m.from) && !avoid.includes(m.to),
    )
    .map((m, i) => ({ m, i, score: (typeOf.get(m.pid) === 'P' ? 10 : 0) + far(m) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, 4)
    .map((x) => x.m);
}

/** A face-down Trap, then a quiet move of ours, then an enemy move that springs it. */
function springTrap(w: Search, start: GameState, side: Side, iid: number, def: CardDef, seqs: Pick[][]) {
  const enemy = otherSide(side);
  const enemyNow = genLegal(buildPosition(start, 0), enemy);
  const reach = new Set(enemyNow.map((m) => m.to));
  const capturable = new Set(enemyNow.flatMap((m) => (m.cap === undefined ? [] : [m.cap])));
  const land = def.trap?.trigger === 'land';
  const ranked = seqs
    .map((picks, i) => {
      const { sqs, pids } = pickedSquares(start, picks);
      const score = sqs.filter((q) => reach.has(q)).length + pids.filter((p) => capturable.has(p)).length * 2;
      return { picks, i, score };
    })
    .filter((x) => !land || x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    // a landing trap tries every square an enemy piece can reach (Rook Cage wants a rook's);
    // the others try their best few anchors against every enemy reply
    .slice(0, land ? 40 : 6);
  for (const { picks } of ranked) {
    if (w.left <= 0) return null;
    const set: Action = { t: 'PLAY_CARD', iid, picks };
    const r0 = tryApply(w, start, side, set);
    if (!r0.ok) continue;
    const { sqs } = pickedSquares(start, picks);
    for (const m1 of quietMoves(r0.state, side, sqs).slice(0, land ? 1 : 4)) {
      if (w.left <= 0) return null;
      const r1 = tryApply(w, r0.state, side, moveAction(m1));
      if (!r1.ok || r1.state.result || r1.state.turn.side !== enemy) continue;
      const replies = legalMovesFor(r1.state, enemy)
        .map((m, i) => ({ m, i, score: (sqs.includes(m.to) ? 4 : 0) + (m.cap !== undefined ? 2 : 0) }))
        .filter((x) => !land || x.score >= 4)
        .sort((a, b) => b.score - a.score || a.i - b.i)
        .slice(0, 24);
      for (const { m } of replies) {
        if (w.left <= 0) return null;
        const r2 = tryApply(w, r1.state, enemy, moveAction(m));
        if (r2.ok && r2.events.some(({ ev }) => ev.t === 'TRAP_SPRUNG' && ev.iid === iid))
          return [
            { actor: side, action: set },
            { actor: side, action: moveAction(m1) },
            { actor: enemy, action: moveAction(m) },
          ];
      }
    }
  }
  return null;
}

/** A face-down Counter, a quiet move of ours, then an enemy card that it cancels. */
function fireCounter(w: Search, start: GameState, side: Side, iid: number, def: CardDef, picks: Pick[]) {
  const n = def.counter?.negates;
  if (!n) return null;
  const enemy = otherSide(side);
  const baits = allCards().filter(
    (c) =>
      c.placement !== 'set' &&
      (n.rarity === 'any' || n.rarity.includes(c.rarity)) &&
      (!n.cls || n.cls.includes(c.cls)),
  );
  for (const bait of baits) {
    if (w.left <= 0) return null;
    const s = cloneState(start);
    const bid = s.nextId++;
    s.players[enemy].hand.push({ iid: bid, id: bait.id, got: s.turn.seq });
    const set: Action = { t: 'PLAY_CARD', iid, picks };
    const r0 = tryApply(w, s, side, set);
    if (!r0.ok) continue;
    const m1 = quietMoves(r0.state, side, [])[0];
    if (!m1) return null;
    const r1 = tryApply(w, r0.state, side, moveAction(m1));
    if (!r1.ok || r1.state.result || r1.state.turn.side !== enemy) continue;
    const seqs = bait.targets.length
      ? enumerateSequences(playCtx(r1.state, enemy, bait, bid), bait.targets, n.mustTargetOwner ? 6 : 1)
      : [[]];
    for (const bp of seqs) {
      const play: Action = { t: 'PLAY_CARD', iid: bid, picks: bp };
      const r2 = tryApply(w, r1.state, enemy, play);
      if (
        r2.ok &&
        r2.events.some(({ ev }) => ev.t === 'CARD_CANCELLED' && ev.by === def.id && ev.bySide === side)
      )
        return {
          start: s,
          steps: [
            { actor: side, action: set },
            { actor: side, action: moveAction(m1) },
            { actor: enemy, action: play },
          ],
        };
    }
  }
  return null;
}

const VALUE: Record<string, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9 };

/**
 * The dash that shows No Limits off best: two strikes, then one, then the longest run; the most
 * material taken first. Null when `side` has nothing that dashes.
 */
function showDash(s: GameState, side: Side): Move | null {
  const value = (id: number | undefined) => {
    const p = id === undefined ? undefined : s.pieces.find((x) => x.id === id);
    return p ? (VALUE[p.type] ?? 1) : 0;
  };
  let best: Move | null = null;
  let top = -1;
  for (const m of legalMovesFor(s, side)) {
    if (!m.path) continue;
    const strikes = Number(m.cap1 !== undefined) + Number(m.cap !== undefined);
    const score = strikes * 1000 + (value(m.cap1) + value(m.cap)) * 10 + m.path.length;
    if (score > top) {
      top = score;
      best = m;
    }
  }
  return best;
}

/** The preview script for card `id`, or null when it has no legal play in any test position. */
export function buildPreview(id: string, budget = BUDGET): PreviewScript | null {
  const def = cardDef(id);
  if (!def) return null;
  const w: Search = { left: budget };
  let fallback: PreviewScript | null = null;
  const positions = id === NO_LIMITS_ID ? [DASH_POSITION, ...PREVIEW_POSITIONS] : PREVIEW_POSITIONS;
  for (const pos of positions) {
    const base = previewStart(pos);
    if (typeof base === 'string') continue;
    const side = base.turn.side as Side;
    const start = cloneState(base);
    const iid = start.nextId++;
    start.players[side].hand.push({ iid, id, got: start.turn.seq });
    const isSet = def.placement === 'set';
    const seqs = def.targets.length
      ? enumerateSequences(playCtx(start, side, def, iid), def.targets, isSet ? 40 : 1)
      : [[]];
    const first = seqs[0];
    if (!first) continue;
    const play: Action = { t: 'PLAY_CARD', iid, picks: first };
    if (!apply(start, side, play).ok) continue;
    const plain: PreviewScript = {
      id,
      start,
      side,
      steps: [{ actor: side, action: play }],
      outcome: isSet ? 'set' : 'played',
    };
    if (id === NO_LIMITS_ID) {
      const played = apply(start, side, play);
      const dash = played.ok ? showDash(played.state, side) : null;
      if (dash)
        return {
          ...plain,
          steps: [...plain.steps, { actor: side, action: moveAction(dash) }],
          outcome: 'dashed',
        };
    }
    if (!isSet) return plain;
    if (def.trap && def.trap.trigger !== 'none') {
      const steps = springTrap(w, start, side, iid, def, seqs);
      if (steps) return { id, start, side, steps, outcome: 'sprung' };
    } else if (def.counter?.negates) {
      const found = fireCounter(w, start, side, iid, def, first);
      if (found) return { id, start: found.start, side, steps: found.steps, outcome: 'cancelled' };
    }
    fallback ??= plain;
    if (w.left <= 0) break;
  }
  return fallback;
}
