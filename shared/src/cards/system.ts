/**
 * Installs the card layer into the engine: move/turn hooks, duration ticking, built-in status
 * behaviours, visibility (Fog of War, reveals) and the card action handler.
 */
import { installCardActions } from '../engine/actions.js';
import { chebyshev, fileOf, getPiece, neighbours, rankOf } from '../engine/board.js';
import { EventLog, type GameEvent } from '../engine/events.js';
import { buildPosition, inCheck } from '../engine/movegen.js';
import { performMove } from '../engine/moves.js';
import { cloneState } from '../engine/state.js';
import {
  EFFECT_KINDS,
  registerPlayerStatusKind,
  registerStatusKind,
  ticksOnTurnEnd,
} from '../engine/kinds.js';
import {
  destroyPiece,
  displace,
  emptyInFirstRanks,
  nearestEmpty,
  setController,
  standable,
  vanish,
} from '../engine/ops/pieces.js';
import { removeEffect } from '../engine/ops/effects.js';
import { getPlayerStatus, playerStatuses, removePlayerStatus } from '../engine/ops/player.js';
import { expireStatus, hasStatus } from '../engine/ops/status.js';
import {
  BURNOUT_TURNS,
  installBurnout,
  installSourceClass,
  NO_LIMITS_ID,
  withSource,
} from '../engine/mythic.js';
import { EVENT_FILTERS, VISIBILITY } from '../engine/project.js';
import { installCardSystem, type Ctx, type MoveHooks, type MoveInfo } from '../engine/registry.js';
import { rngPick } from '../engine/rng.js';
import { placePiece } from '../engine/board.js';
import type { ExtraMove, GameState, Move, Piece, PieceType, Side } from '../engine/types.js';
import { otherSide } from '../engine/types.js';
import { cardDef } from './catalog.js';
import {
  activateBlockReason,
  cardCap,
  handleCardAction,
  playBlockReason,
  resolveCtx,
  springTrap,
} from './play.js';
import { rescuePossible } from './rescue.js';
import type { TrapInfo } from './types.js';
import { discardCard, handCapacity, turnStartEconomy } from './wheel.js';

// ---------------------------------------------------------------------------------------------
// Listener registries card definitions push into
// ---------------------------------------------------------------------------------------------

export type CaptureListener = (ctx: Ctx, capturer: Piece | null, victim: Piece, sq: number) => void;
export type MoveListener = (ctx: Ctx, mover: Piece, m: Move, info: MoveInfo) => void;
export type SideListener = (ctx: Ctx, side: Side) => void;
export type CaptureInterceptor = (
  ctx: Ctx,
  capturer: Piece,
  victim: Piece,
  m: Move,
) => 'reverse' | 'negate' | undefined;

export const LISTENERS = {
  /** After a capture: the victim is off the board and a capturing piece has already landed. */
  captured: [] as CaptureListener[],
  /** After a chess move completed (capturer on its new square). */
  moved: [] as MoveListener[],
  turnStart: [] as SideListener[],
  turnEnd: [] as SideListener[],
  round: [] as ((ctx: Ctx) => void)[],
  intercept: [] as CaptureInterceptor[],
};

const alive = (s: GameState, p: Piece) => s.pieces.includes(p) && p.sq >= 0;

// ---------------------------------------------------------------------------------------------
// Move hooks
// ---------------------------------------------------------------------------------------------

function trapsWith(s: GameState, owner: Side, pred: (id: string) => boolean) {
  return s.players[owner].faceDown.filter((fd) => {
    const d = cardDef(fd.id);
    return !!d?.trap && pred(fd.id);
  });
}

/** Squares of visible zones whose landing/capture handlers can move or destroy the mover. */
function landingRisk(s: GameState): Set<number> | null {
  let out: Set<number> | null = null;
  for (const e of s.effects) {
    if (e.board !== 0 || !e.sqs || e.hidden) continue;
    const k = EFFECT_KINDS[e.k];
    if (!k?.onLand && !k?.onCapture) continue;
    out ??= new Set<number>();
    for (const q of e.sqs) out.add(q);
  }
  return out;
}

/**
 * Would this (otherwise legal) move leave the mover's own king in check once the visible zone
 * effects of its landing resolve (Ice Patch slide, Retreat push, Portal, Spike Strip, Mutual
 * Destruction)? Simulated with public information only, so hidden traps never leak.
 */
function landingExposesKing(s: GameState, side: Side, m: Move): boolean {
  const sim = cloneState(s);
  performMove({ s: sim, log: new EventLog(), sim: true, visibleOnly: true }, m);
  return inCheck(buildPosition(sim, 0), side);
}

const moveHooks: MoveHooks = {
  beforeCapture(ctx, capturer, victim, m) {
    if (m.board !== 0 || victim.ctrl === 2 || ctx.visibleOnly) return undefined;
    const owner = victim.ctrl as Side;
    if (capturer.ctrl === owner) return undefined;
    for (const fd of trapsWith(ctx.s, owner, (id) => cardDef(id)!.trap!.trigger === 'beforeCapture')) {
      const def = cardDef(fd.id)!;
      const info: TrapInfo = { set: fd, intruder: capturer, victim, sq: victim.sq, board: 0 };
      if (def.trap!.matches && !def.trap!.matches(resolveCtx(ctx, owner, def, fd.iid), info)) continue;
      const verdict = springTrap(ctx, owner, fd, info);
      if (verdict) return verdict;
    }
    for (const f of LISTENERS.intercept) {
      const v = f(ctx, capturer, victim, m);
      if (v) return v;
    }
    return undefined;
  },

  afterCapture(ctx, capturer, victim, sq, board) {
    if (board !== 0 || ctx.visibleOnly) return;
    const s = ctx.s;
    // Traps attached to the captured piece.
    for (const side of [0, 1] as const) {
      for (const fd of [...s.players[side].faceDown]) {
        if (fd.pieceId !== victim.id) continue;
        const def = cardDef(fd.id);
        if (def?.trap?.trigger !== 'attachedCaptured') continue;
        const info: TrapInfo = { set: fd, victim, sq, board, ...(capturer ? { intruder: capturer } : {}) };
        springTrap(ctx, side, fd, info);
      }
    }
    // "When an enemy captures one of your pieces" traps (Whistle).
    if (victim.ctrl !== 2 && capturer && capturer.ctrl !== victim.ctrl) {
      const owner = victim.ctrl as Side;
      for (const fd of trapsWith(s, owner, (id) => cardDef(id)!.trap!.trigger === 'ownerCaptured')) {
        const def = cardDef(fd.id)!;
        const info: TrapInfo = { set: fd, intruder: capturer, victim, sq, board };
        if (def.trap!.matches && !def.trap!.matches(resolveCtx(ctx, owner, def, fd.iid), info)) continue;
        springTrap(ctx, owner, fd, info);
      }
    }
    for (const f of LISTENERS.captured) f(ctx, capturer, victim, sq);
    // Attached traps that did not fire are lost with their piece.
    for (const pl of s.players) pl.faceDown = pl.faceDown.filter((fd) => fd.pieceId !== victim.id);
    s.effects = s.effects.filter((e) => e.pid !== victim.id);
  },

  afterMove(ctx, mover, m, info) {
    if (m.board !== 0) return;
    const s = ctx.s;
    if (!alive(s, mover)) return;
    // Zone captures (a No Limits dash may have struck twice, M10), then zone landings.
    const takes: [Piece, number][] = [];
    if (info.captured && info.victim1 && info.capSq1 !== undefined) takes.push([info.victim1, info.capSq1]);
    if (info.captured && info.victim && info.capSq !== undefined) takes.push([info.victim, info.capSq]);
    for (const [victim, capSq] of takes) {
      for (const e of [...s.effects]) {
        if (!alive(s, mover)) break;
        if (e.board !== 0 || !e.sqs?.includes(capSq) || !s.effects.includes(e)) continue;
        EFFECT_KINDS[e.k]?.onCapture?.(withSource(ctx, e.owner, e.src), e, mover, victim, capSq);
      }
    }
    // A landing effect that moves the piece (slide, push, portal) ends landing processing.
    const landed = mover.sq;
    for (const e of [...s.effects]) {
      if (!alive(s, mover) || mover.sq !== landed) break;
      if (e.board !== 0 || !e.sqs?.includes(landed) || !s.effects.includes(e)) continue;
      EFFECT_KINDS[e.k]?.onLand?.(withSource(ctx, e.owner, e.src), e, mover, m);
    }
    if (ctx.visibleOnly) return;
    // Enemy traps on the landing square.
    // Kings never spring traps: they are immune to card effects (DECISIONS).
    if (alive(s, mover) && mover.ctrl !== 2 && mover.type !== 'K') {
      const owner = otherSide(mover.ctrl as Side);
      for (const fd of [...s.players[owner].faceDown]) {
        if (!alive(s, mover)) break;
        const def = cardDef(fd.id);
        if (def?.trap?.trigger !== 'land' || fd.sq !== m.to || (fd.board ?? 0) !== 0) continue;
        const ti: TrapInfo = { set: fd, intruder: mover, sq: m.to, from: m.from, board: 0 };
        if (def.trap.matches && !def.trap.matches(resolveCtx(ctx, owner, def, fd.iid), ti)) continue;
        springTrap(ctx, owner, fd, ti);
      }
    }
    for (const f of LISTENERS.moved) {
      if (!s.pieces.includes(mover)) break;
      f(ctx, mover, m, info);
    }
  },

  turnEnd(ctx, side) {
    for (const e of [...ctx.s.effects])
      if (ctx.s.effects.includes(e)) EFFECT_KINDS[e.k]?.onTurnEnd?.(withSource(ctx, e.owner, e.src), e, side);
    for (const f of LISTENERS.turnEnd) f(ctx, side);
  },

  tick(ctx, side) {
    tickTurnEnd(ctx, side);
  },

  roundEnd(ctx) {
    for (const e of [...ctx.s.effects])
      if (ctx.s.effects.includes(e)) EFFECT_KINDS[e.k]?.onRound?.(withSource(ctx, e.owner, e.src), e);
    for (const f of LISTENERS.round) f(ctx);
    tickRound(ctx);
  },

  turnStart(ctx, side) {
    const s = ctx.s;
    for (const e of [...s.effects])
      if (s.effects.includes(e)) EFFECT_KINDS[e.k]?.onTurnStart?.(withSource(ctx, e.owner, e.src), e, side);
    // Extra moves banked during the opponent's turn ("immediate extra move").
    for (const st of playerStatuses(s, side, 'pendingExtraMove')) {
      s.turn.extra.push({ ...(st.v as unknown as ExtraMove) });
      removePlayerStatus(ctx, side, st);
    }
    if (getPlayerStatus(s, side, 'chronoBubble')) s.turn.extra.push({ noCapture: true, src: 'RLM-L02' });
    for (const f of LISTENERS.turnStart) f(ctx, side);
  },

  filterMoves(s, side, moves) {
    let out = moves;
    // Visible zone landing effects count for self-check (DECISIONS: "zone self-check").
    const risky = landingRisk(s);
    if (risky)
      out = out.filter((m) => {
        const capSq = m.cap !== undefined ? getPiece(s, m.cap)?.sq : undefined;
        const capSq1 = m.cap1 !== undefined ? getPiece(s, m.cap1)?.sq : undefined;
        if (
          !risky.has(m.to) &&
          (capSq === undefined || !risky.has(capSq)) &&
          (capSq1 === undefined || !risky.has(capSq1))
        )
          return true;
        return !landingExposesKing(s, side, m);
      });
    const fm = getPlayerStatus(s, side, 'forcedMover');
    if (fm) {
      const forced = out.filter((m) => m.pid === fm.v);
      if (forced.length) out = forced;
    }
    for (const p of s.pieces) {
      if (p.ctrl !== side || p.board !== 0 || !hasStatus(p, 'provoked')) continue;
      const caps = out.filter((m) => m.pid === p.id && (m.cap !== undefined || m.cap1 !== undefined));
      if (caps.length) {
        out = caps;
        break;
      }
    }
    return out;
  },
};

// ---------------------------------------------------------------------------------------------
// Durations (§6 + "never the turn in progress")
// ---------------------------------------------------------------------------------------------

function tickTurnEnd(ctx: Ctx, side: Side): void {
  const s = ctx.s;
  const seq = s.turn.seq;
  for (const p of [...s.pieces]) {
    for (const st of [...p.st]) {
      if (!s.pieces.includes(p)) break;
      if (st.tick === 'turn') {
        expireStatus(ctx, p, st);
        continue;
      }
      if (!ticksOnTurnEnd(st.tick, st.by, p.ctrl, side) || st.born === seq || st.n < 0) continue;
      st.n--;
      if (st.n <= 0) expireStatus(ctx, p, st);
    }
  }
  for (const e of [...s.effects]) {
    if (!s.effects.includes(e)) continue;
    if (e.tick === 'turn') {
      removeEffect(ctx, e, 'expired');
      continue;
    }
    if (!ticksOnTurnEnd(e.tick, e.owner, e.owner, side) || e.born === seq || e.n < 0) continue;
    e.n--;
    if (e.n <= 0) removeEffect(ctx, e, 'expired');
  }
  for (const who of [0, 1] as const) {
    for (const st of [...s.players[who].st]) {
      if (st.tick === 'turn' && who === side) {
        removePlayerStatus(ctx, who, st, true);
        continue;
      }
      // Player statuses: 'po' = the affected player's turns.
      const counts = st.tick === 'po' ? who === side : ticksOnTurnEnd(st.tick, st.by, who, side);
      if (!counts || st.born === seq || st.n < 0) continue;
      st.n--;
      if (st.n <= 0) removePlayerStatus(ctx, who, st, true);
    }
  }
  const pl = s.players[side];
  for (const fd of [...pl.faceDown]) {
    if (fd.n < 0 || fd.born === seq) continue;
    fd.n--;
    if (fd.n > 0) continue;
    pl.faceDown = pl.faceDown.filter((x) => x !== fd);
    ctx.log.emitPrivate(
      side,
      { t: 'CARD_EXPIRED', side, iid: fd.iid, card: fd.id },
      { t: 'CARD_EXPIRED', side },
    );
    const def = cardDef(fd.id);
    def?.counter?.onExpire?.(resolveCtx(ctx, side, def, fd.iid), fd);
  }
  for (const pr of [...pl.primed]) {
    if (pr.born === seq) continue;
    pr.n--;
    if (pr.n > 0) continue;
    pl.primed = pl.primed.filter((x) => x !== pr);
    ctx.log.emit({ t: 'PRIMED_EXPIRED', side, iid: pr.iid, card: pr.id });
  }
  s.reveals = s.reveals.filter((r) => {
    if (r.tick === 'turn') return false;
    if (r.tick !== 'own' || r.to !== side || r.born === seq) return true;
    r.n--;
    return r.n > 0;
  });
  for (const c of pl.hand) {
    if (!c.locked) continue;
    if (c.lockBorn === seq) continue;
    c.locked--;
    if (c.locked <= 0) delete c.locked;
  }
}

function tickRound(ctx: Ctx): void {
  const s = ctx.s;
  const seq = s.turn.seq;
  for (const p of [...s.pieces]) {
    for (const st of [...p.st]) {
      if (st.tick !== 'round' || st.born === seq || st.n < 0 || !s.pieces.includes(p)) continue;
      st.n--;
      if (st.n <= 0) expireStatus(ctx, p, st);
    }
  }
  for (const e of [...s.effects]) {
    if (e.tick !== 'round' || e.born === seq || e.n < 0 || !s.effects.includes(e)) continue;
    e.n--;
    if (e.n <= 0) removeEffect(ctx, e, 'expired');
  }
  for (const who of [0, 1] as const) {
    for (const st of [...s.players[who].st]) {
      if (st.tick !== 'round' || st.born === seq || st.n < 0) continue;
      st.n--;
      if (st.n <= 0) removePlayerStatus(ctx, who, st, true);
    }
  }
  s.reveals = s.reveals.filter((r) => {
    if (r.tick !== 'round' || r.born === seq) return true;
    r.n--;
    return r.n > 0;
  });
}

// ---------------------------------------------------------------------------------------------
// Built-in status behaviours
// ---------------------------------------------------------------------------------------------

const S = (k: Parameters<typeof registerStatusKind>[0]) => registerStatusKind(k);
S({ k: 'frozen', name: 'Frozen', icon: '❄️', negative: true });
S({ k: 'shielded', name: 'Shielded', icon: '🛡️', negative: false });
S({ k: 'hasted', name: 'Hasted', icon: '💨', negative: false });
S({ k: 'ghost', name: 'Ghost', icon: '👻', negative: false });
S({ k: 'marked', name: 'Marked', icon: '🎯', negative: true });
S({
  k: 'doomed',
  name: 'Doomed',
  icon: '💀',
  negative: true,
  onExpire: (ctx, p, st) =>
    void destroyPiece(withSource(ctx, st.by, st.src), p, 'timer', st.src ? { src: st.src } : {}),
});
S({ k: 'slowed', name: 'Slowed', icon: '🐌', negative: true });
S({ k: 'disarmed', name: 'Disarmed', icon: '🚫', negative: true });
S({
  k: 'controlled',
  name: 'Controlled',
  icon: '🪢',
  negative: false,
  onExpire: (ctx, p, st) => {
    const back = (st.v as Side | undefined) ?? p.color;
    p.ctrl = back;
    if (ctx.s.ep?.pid === p.id) ctx.s.ep = null;
    ctx.log.emit({ t: 'PIECE_CONTROL', board: p.board, pid: p.id, ctrl: back });
  },
});
S({
  k: 'transformed',
  name: 'Transformed',
  icon: '✨',
  negative: false,
  onExpire: (ctx, p, st) => {
    const back = (st.v as PieceType | undefined) ?? p.baseType;
    const from = p.type;
    p.type = back;
    // A pawn reverting on its far rank promotes (auto-Queen, see DECISIONS).
    if (back === 'P' && p.sq >= 0) {
      const b = ctx.s.boards[p.board]!;
      const r = rankOf(b.w, p.sq);
      if ((p.ctrl === 0 && r === b.h - 1) || (p.ctrl === 1 && r === 0)) {
        p.type = 'Q';
        p.baseType = 'Q';
      }
    }
    if (p.sq >= 0)
      ctx.log.emit({
        t: 'PIECE_TRANSFORMED',
        board: p.board,
        pid: p.id,
        sq: p.sq,
        from,
        to: p.type,
        ...(st.src ? { src: st.src } : {}),
      });
  },
});
S({ k: 'moveAs', name: 'Moves as', icon: '🔀', negative: false });
S({ k: 'addMove', name: 'Extra movement', icon: '➕', negative: false });
S({
  k: 'fuse',
  name: 'Fuse',
  icon: '💣',
  negative: true,
  onExpire: (outer, p, st) => {
    if (p.sq < 0) return;
    const ctx = withSource(outer, st.by, st.src);
    const b = ctx.s.boards[p.board]!;
    const around = neighbours(b, p.sq);
    ctx.log.emit({ t: 'FX', key: 'explosion', board: p.board, sqs: [p.sq, ...around] });
    destroyPiece(ctx, p, 'timer', st.src ? { src: st.src } : {});
    for (const sq of around) {
      const id = b.cells[sq];
      const q = id ? getPiece(ctx.s, id) : undefined;
      if (q) destroyPiece(ctx, q, 'timer', st.src ? { src: st.src } : {});
    }
  },
});
S({ k: 'cloak', name: 'Cloaked', icon: '🫥', negative: false });
S({ k: 'resolve', name: 'Resolve', icon: '💪', negative: false });
S({ k: 'ironclad', name: 'Ironclad', icon: '⚙️', negative: false });
S({ k: 'hobbled', name: 'Hobbled', icon: '🦯', negative: true });
S({ k: 'needled', name: 'Needled', icon: '📌', negative: true });
S({ k: 'provoked', name: 'Provoked', icon: '😤', negative: true });
S({ k: 'linked', name: 'Linked', icon: '🔗', negative: false });
S({ k: 'sentinel', name: 'Sentinel', icon: '👁️', negative: false });
S({ k: 'brawler', name: 'Brawler', icon: '🥊', negative: false });
S({ k: 'sidewinder', name: 'Sidewinder', icon: '↔️', negative: false });
S({ k: 'doubleTime', name: 'Double Time', icon: '⏩', negative: false });
S({ k: 'kingStride', name: "King's Stride", icon: '👣', negative: false });
S({ k: 'warriorKing', name: 'Warrior King', icon: '⚔️', negative: false });
S({ k: 'quickStep', name: 'Quick Step', icon: '👟', negative: false });
S({
  k: 'decoy',
  name: 'Decoy',
  icon: '🎭',
  negative: false,
  onExpire: (ctx, p, st) => vanish(ctx, p, st.src),
});
S({ k: 'hunted', name: 'Hunted', icon: '🏹', negative: true });
S({ k: 'sanctum', name: 'Sanctum', icon: '⛪', negative: false });
S({ k: 'rallied', name: 'Rallied', icon: '🚩', negative: false });
S({ k: 'shieldAura', name: 'Standard', icon: '🚩', negative: false });
S({ k: 'reverseFrozen', name: 'Stuck', icon: '🧊', negative: true });
S({ k: 'mimic', name: 'Mimic', icon: '🪞', negative: false });
S({ k: 'soulbound', name: 'Soulbound', icon: '🔗', negative: false });
// Mythic passives (M9): permanent, engine-managed (see engine/mythic.ts).
S({ k: 'parry', name: 'Parry', icon: '🤺', negative: false });
S({ k: 'bounce', name: 'Bounce', icon: '🪃', negative: false });
S({ k: 'warded', name: 'Warded', icon: '🔰', negative: false });
// No Limits (M10): its heat; the value is { streak, turn } (engine/mythic.ts).
S({ k: 'overdrive', name: 'Overdrive', icon: '♨️', negative: false });
S({
  k: 'banished',
  name: 'Banished',
  icon: '🌀',
  negative: false,
  onExpire: (ctx, p, st) =>
    returnFromBanish(ctx, p, st.v as { sq: number; mode: string } | undefined, st.src),
});

export function returnFromBanish(
  ctx: Ctx,
  p: Piece,
  v: { sq: number; mode: string } | undefined,
  src?: string,
): void {
  const s = ctx.s;
  if (!s.pieces.includes(p) || p.sq >= 0) return;
  const ok = standable(ctx, 0);
  let to: number | null = null;
  if (v?.mode === 'firstTwoRanks') {
    const opts = emptyInFirstRanks(ctx, p.color, 2);
    to = opts.length ? rngPick(s.rng, opts) : null;
  } else if (v?.mode === 'backRank') {
    const opts = emptyInFirstRanks(ctx, p.color, 1);
    to = opts.length ? rngPick(s.rng, opts) : null;
  } else if (v && ok(v.sq)) to = v.sq;
  to ??= nearestEmpty(ctx, 0, v?.sq ?? 27);
  if (to === null) {
    vanish(ctx, p, src);
    return;
  }
  placePiece(s, p, 0, to);
  ctx.log.emit({ t: 'PIECE_RETURNED', board: 0, pid: p.id, sq: to, ...(src ? { src } : {}) });
}

const P = (k: Parameters<typeof registerPlayerStatusKind>[0]) => registerPlayerStatusKind(k);
P({ k: 'silenced', name: 'Silenced', icon: '🤐', negative: true });
P({ k: 'jammed', name: 'Jammed', icon: '📵', negative: true });
P({ k: 'extraCard', name: 'Double Hand', icon: '🃏', negative: false });
P({
  k: 'slotBonus',
  name: 'Bandolier',
  icon: '🎒',
  negative: false,
  onExpire: (ctx, side) => {
    const pl = ctx.s.players[side];
    while (pl.hand.length > handCapacity(ctx.s, side)) {
      const victim = [...pl.hand].reverse().find((c) => !c.keep);
      if (!victim) break;
      discardCard(ctx, side, victim.iid, 'bandolier');
    }
  },
});
P({ k: 'wheelRareBoost', name: 'Lucky Charm', icon: '🍀', negative: false });
P({ k: 'wheelCommonReroll', name: 'Four-Leaf Clover', icon: '☘️', negative: false });
P({ k: 'wheelMinRare', name: 'Bargain Bin', icon: '🏷️', negative: false });
P({ k: 'foresight', name: 'Foresight', icon: '🔮', negative: false });
P({ k: 'looter', name: 'Looter', icon: '💰', negative: false });
P({ k: 'bloodlust', name: 'Bloodlust', icon: '🩸', negative: false });
P({ k: 'necromancy', name: 'Necromancy', icon: '🧟', negative: false });
P({ k: 'chronoBubble', name: 'Chrono Bubble', icon: '⏳', negative: false });
P({ k: 'doubleOrNothing', name: 'Double or Nothing', icon: '🪙', negative: false });
P({ k: 'safetyNet', name: 'Safety Net', icon: '🕸️', negative: false });
P({ k: 'scapegoat', name: 'Scapegoat', icon: '🐐', negative: false });
P({ k: 'forcedMover', name: 'Compelled', icon: '🧲', negative: true });
P({ k: 'pendingExtraMove', name: 'Extra move', icon: '⏭️', negative: false });
P({ k: 'peek', name: 'Peeking', icon: '👀', negative: false });
P({ k: 'cantCard', name: 'No cards', icon: '🚷', negative: true });
P({ k: 'pendingRevive', name: 'Rising dead', icon: '🧟', negative: false });

// ---------------------------------------------------------------------------------------------
// Visibility: Fog of War and reveals (§7.9)
// ---------------------------------------------------------------------------------------------

function fogFor(s: GameState, viewer: Side): Set<number> | null {
  const fog = s.effects.find((e) => e.k === 'fogOfWar' && e.owner !== viewer);
  if (!fog) return null;
  const b = s.boards[0]!;
  const out = new Set<number>();
  const mine = s.pieces.filter((p) => p.board === 0 && p.sq >= 0 && p.ctrl === viewer);
  for (let sq = 0; sq < b.cells.length; sq++) {
    for (const p of mine)
      if (chebyshev(b.w, sq, p.sq) <= 2) {
        out.add(sq);
        break;
      }
  }
  return out;
}

VISIBILITY.visibleSquares = fogFor;
VISIBILITY.seesHand = (s, viewer) => s.reveals.some((r) => r.to === viewer && r.what === 'hand');
VISIBILITY.seesFaceDown = (s, viewer) => s.reveals.some((r) => r.to === viewer && r.what === 'faceDown');
VISIBILITY.cardCap = (s) => cardCap(s);
VISIBILITY.blockReason = (s, side, iid) => playBlockReason(s, side, iid);
VISIBILITY.activateReason = (s, side, iid) => activateBlockReason(s, side, iid);

function eventSquares(ev: GameEvent): { board: number; sqs: number[] } | null {
  switch (ev.t) {
    case 'PIECE_MOVED':
      // a No Limits dash names every square it ran across (M10)
      return { board: ev.board, sqs: ev.path ? [ev.from, ...ev.path] : [ev.from, ev.to] };
    case 'PIECE_PUSHED':
    case 'PIECE_TELEPORTED':
      return { board: ev.board, sqs: [ev.from, ev.to] };
    case 'PIECE_CAPTURED':
    case 'PIECE_DESTROYED':
    case 'PIECE_SPAWNED':
    case 'PIECE_TRANSFORMED':
    case 'PIECE_RETURNED':
    case 'PIECE_BANISHED':
      return { board: ev.board, sqs: [ev.sq] };
    case 'PIECE_SWAPPED':
      return { board: ev.board, sqs: [ev.aTo, ev.bTo] };
    default:
      return null;
  }
}

EVENT_FILTERS.filterPublic = (s, viewer, ev) => {
  const vis = fogFor(s, viewer);
  if (!vis) return ev;
  // Every square an event names must be visible, or it would reveal where a hidden piece went
  // (or came from); the client self-heals to the projected board instead.
  const where = eventSquares(ev);
  if (where && where.board === 0 && !where.sqs.every((q) => vis.has(q))) return null;
  if ((ev.t === 'STATUS_ADDED' || ev.t === 'STATUS_REMOVED') && ev.pid) {
    const p = getPiece(s, ev.pid);
    if (p && p.board === 0 && p.sq >= 0 && p.ctrl !== viewer && !vis.has(p.sq)) return null;
  }
  return ev;
};

// ---------------------------------------------------------------------------------------------

/** Squares within distance d (Chebyshev) of sq on the main board. */
export function within(s: GameState, sq: number, d: number): number[] {
  const b = s.boards[0]!;
  const out: number[] = [];
  for (let q = 0; q < b.cells.length; q++) if (q !== sq && chebyshev(b.w, q, sq) <= d) out.push(q);
  return out;
}

export function dirTowardOwnBack(p: Piece): number {
  return p.color === 0 ? -1 : 1;
}

export { fileOf, rankOf, displace };

let installed = false;
export function installCards(): void {
  if (installed) return;
  installed = true;
  installCardSystem({ onTurnStart: turnStartEconomy, rescuePossible }, moveHooks);
  installCardActions(handleCardAction);
  installSourceClass((src) => cardDef(src)?.cls);
  // No Limits burns out (M10): the opponent controls it for their next two turns.
  installBurnout((ctx, p, to) => {
    setController(ctx, p, to, BURNOUT_TURNS, to, NO_LIMITS_ID);
  });
}
