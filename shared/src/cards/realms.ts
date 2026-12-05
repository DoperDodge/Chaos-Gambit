/**
 * Realms (§7.7): the main board freezes, borrowed pieces fight on a fresh sub-board with
 * standard movement (no kings, castling, en passant, promotion or cards), then survivors return
 * to their original squares and the caster continues their turn.
 */
import { RuleError } from '../engine/actions.js';
import {
  chebyshev,
  emptyBoard,
  getPiece,
  liftPiece,
  mustPiece,
  PIECE_VALUE,
  placePiece,
} from '../engine/board.js';
import { buildPosition, genLegal, genPseudo } from '../engine/movegen.js';
import { performMove } from '../engine/moves.js';
import { spawnPiece, vanish } from '../engine/ops/pieces.js';
import type { Ctx } from '../engine/registry.js';
import { rngInt } from '../engine/rng.js';
import {
  otherSide,
  type JsonObject,
  type Move,
  type Piece,
  type PieceType,
  type RealmState,
  type Side,
} from '../engine/types.js';

export interface RealmKind {
  k: string;
  name: string;
  /** Extra end condition after each realm move; return a reason to end. */
  checkEnd?(ctx: Ctx, r: RealmState): string | null;
  /** Neutral AI turn (Dragon). */
  aiMove?(ctx: Ctx, r: RealmState): void;
  /** Custom handling of survivors (Underworld Duel revives them). Default: return home. */
  onExit?(ctx: Ctx, r: RealmState, survivors: Piece[]): void;
  /** After the realm closed (rewards). */
  afterExit?(ctx: Ctx, r: RealmState, reason: string): void;
}

export const REALM_KINDS: Record<string, RealmKind | undefined> = Object.create(null) as Record<
  string,
  RealmKind | undefined
>;
export function registerRealmKind(k: RealmKind): void {
  REALM_KINDS[k.k] = k;
}

export interface RealmSpec {
  card: string;
  kind: string;
  caster: Side;
  w: number;
  h: number;
  /** Caster turns inside the realm. */
  turns: number;
  /** Borrowed main-board pieces and their realm start squares. */
  borrow: { pid: number; sq: number }[];
  /** Pieces that exist only in the realm (revived captured pieces, the Dragon). */
  create?: { type: PieceType; color: Side; ctrl: Side | 2; sq: number; tag?: string }[];
  /** Neutral AI replies instead of the opponent. */
  ai?: boolean;
  d?: JsonObject;
}

export function enterRealm(ctx: Ctx, spec: RealmSpec): void {
  const s = ctx.s;
  if (s.realm) throw new RuleError('realm', 'A realm is already open.');
  const board = s.boards.length;
  s.boards.push(emptyBoard(spec.w, spec.h));
  const returnMap: Array<[number, number]> = [];
  for (const { pid, sq } of spec.borrow) {
    const p = mustPiece(s, pid);
    returnMap.push([p.id, p.sq]);
    liftPiece(s, p);
    placePiece(s, p, board, sq);
  }
  const created: number[] = [];
  for (const c of spec.create ?? []) {
    const p = spawnPiece(ctx, c.type, c.color, c.sq, { board, ctrl: c.ctrl, src: spec.card });
    created.push(p.id);
  }
  s.ep = null;
  s.realm = {
    card: spec.card,
    kind: spec.kind,
    caster: spec.caster,
    board,
    toMove: spec.caster,
    casterTurnsLeft: spec.turns,
    casterTurnsTaken: 0,
    returnMap,
    d: { ...(spec.d ?? {}), created, ai: !!spec.ai },
  };
  ctx.log.emit({
    t: 'REALM_ENTERED',
    card: spec.card,
    caster: spec.caster,
    board,
    w: spec.w,
    h: spec.h,
    turns: spec.turns,
  });
  // A realm whose caster cannot move at all ends immediately.
  if (!sideCanMove(ctx, spec.caster)) exitRealm(ctx, 'stalled');
}

function piecesOf(ctx: Ctx, board: number, ctrl: Side | 2): Piece[] {
  return ctx.s.pieces.filter((p) => p.board === board && p.sq >= 0 && p.ctrl === ctrl);
}

function sideCanMove(ctx: Ctx, side: Side): boolean {
  const r = ctx.s.realm;
  if (!r) return false;
  return genLegal(buildPosition(ctx.s, r.board), side).length > 0;
}

export function realmLegal(ctx: Ctx, side: Side): Move[] {
  const r = ctx.s.realm;
  if (!r || r.toMove !== side) return [];
  return genLegal(buildPosition(ctx.s, r.board), side);
}

/** REALM_MOVE. Realm moves don't touch the main game's ply / no-progress / repetition state. */
export function realmMove(ctx: Ctx, actor: Side, from: number, to: number): void {
  const s = ctx.s;
  const r = s.realm;
  if (!r) throw new RuleError('no_realm', 'No realm is open.');
  if (r.toMove !== actor) throw new RuleError('not_your_turn', 'Not your move in the realm.');
  const m = realmLegal(ctx, actor).find((x) => x.from === from && x.to === to);
  if (!m) throw new RuleError('illegal', 'Illegal move.');
  doRealmMove(ctx, m);
  if (actor === r.caster) {
    r.casterTurnsTaken++;
    r.casterTurnsLeft--;
  }
  advance(ctx, actor);
}

function doRealmMove(ctx: Ctx, m: Move): void {
  const t = ctx.s.turn;
  // Remember who moved and what they took (Dragon's Lair rewards the slayer).
  const r = ctx.s.realm;
  if (r) r.d = { ...r.d, lastPid: m.pid, lastCap: m.cap ?? null };
  const keep = { ply: t.ply, noProgress: t.noProgress, lastMove: t.lastMove, captures: t.captures };
  const reps = ctx.s.history.reps;
  performMove(ctx, m);
  t.ply = keep.ply;
  t.noProgress = keep.noProgress;
  t.lastMove = keep.lastMove;
  t.captures = keep.captures;
  ctx.s.history.reps = reps;
  ctx.s.ep = null;
}

function endReason(ctx: Ctx, r: RealmState): string | null {
  const kind = REALM_KINDS[r.kind];
  const custom = kind?.checkEnd?.(ctx, r);
  if (custom) return custom;
  const caster = piecesOf(ctx, r.board, r.caster);
  const opp = r.d.ai ? piecesOf(ctx, r.board, 2) : piecesOf(ctx, r.board, otherSide(r.caster));
  if (!caster.length) return 'caster wiped out';
  if (!opp.length) return 'opponent wiped out';
  return null;
}

/** After a realm move by `moved`: end checks, then hand the move to the other side (or AI). */
function advance(ctx: Ctx, moved: Side): void {
  const s = ctx.s;
  const r = s.realm!;
  const reason = endReason(ctx, r);
  if (reason) return exitRealm(ctx, reason);
  if (moved === r.caster && r.casterTurnsLeft <= 0) return exitRealm(ctx, 'turns');
  if (moved === r.caster) {
    if (r.d.ai) {
      REALM_KINDS[r.kind]?.aiMove?.(ctx, r);
      if (!s.realm) return;
      const after = endReason(ctx, r);
      if (after) return exitRealm(ctx, after);
    } else {
      const opp = otherSide(r.caster);
      if (sideCanMove(ctx, opp)) {
        r.toMove = opp;
        ctx.log.emit({ t: 'REALM_TURN', toMove: opp, casterTurnsLeft: r.casterTurnsLeft });
        return;
      }
    }
  }
  r.toMove = r.caster;
  if (!sideCanMove(ctx, r.caster)) return exitRealm(ctx, 'stalled');
  ctx.log.emit({ t: 'REALM_TURN', toMove: r.caster, casterTurnsLeft: r.casterTurnsLeft });
}

export function exitRealm(ctx: Ctx, reason: string): void {
  const s = ctx.s;
  const r = s.realm;
  if (!r) return;
  const kind = REALM_KINDS[r.kind];
  const survivors = s.pieces.filter((p) => p.board === r.board);
  const created = new Set((r.d.created as number[] | undefined) ?? []);
  if (kind?.onExit) kind.onExit(ctx, r, survivors);
  else {
    for (const p of survivors) {
      const home = r.returnMap.find(([pid]) => pid === p.id);
      if (home) {
        liftPiece(s, p);
        placePiece(s, p, 0, home[1]);
        ctx.log.emit({ t: 'PIECE_RETURNED', board: 0, pid: p.id, sq: home[1], src: r.card });
      } else if (created.has(p.id)) vanish(ctx, p, r.card);
    }
  }
  // Anything still on the realm board (defensive) disappears.
  for (const p of s.pieces.filter((x) => x.board === r.board)) vanish(ctx, p, r.card);
  s.boards.splice(r.board, 1);
  s.realm = null;
  s.realmSeq = s.turn.seq;
  s.turn.mateChecked = false;
  ctx.log.emit({ t: 'REALM_ENDED', card: r.card, caster: r.caster, reason });
  kind?.afterExit?.(ctx, r, reason);
}

/** Dragon-style AI: capture the most valuable piece it can, otherwise approach the nearest. */
export function monsterMove(ctx: Ctx, r: RealmState): void {
  const s = ctx.s;
  const pos = buildPosition(s, r.board);
  const moves = genPseudo(pos, 2);
  if (!moves.length) return;
  const w = s.boards[r.board]!.w;
  const caps = moves.filter((m) => m.cap !== undefined);
  let pool: Move[];
  if (caps.length) {
    const val = (m: Move) => PIECE_VALUE[getPiece(s, m.cap!)?.type ?? 'P'];
    const best = Math.max(...caps.map(val));
    pool = caps.filter((m) => val(m) === best);
  } else {
    const targets = s.pieces.filter((p) => p.board === r.board && p.sq >= 0 && p.ctrl !== 2);
    const dist = (sq: number) => Math.min(...targets.map((t) => chebyshev(w, sq, t.sq)));
    const best = Math.min(...moves.map((m) => dist(m.to)));
    pool = moves.filter((m) => dist(m.to) === best);
  }
  doRealmMove(ctx, pool[rngInt(s.rng, pool.length)]!);
}
