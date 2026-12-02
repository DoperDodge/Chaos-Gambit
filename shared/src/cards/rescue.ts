/**
 * Last Chance (§4.3): when the side to move has no legal chess move, can any held card or primed
 * activation give them one? Simulated on cloned states with a throw-away log; the Counter window
 * is skipped (the search must not read the opponent's hidden cards). Capped and short-circuiting.
 */
import { RuleError } from '../engine/actions.js';
import { EventLog } from '../engine/events.js';
import { buildPosition, inCheck } from '../engine/movegen.js';
import { hasMainMove } from '../engine/rules.js';
import type { Ctx } from '../engine/registry.js';
import { cloneState } from '../engine/state.js';
import type { GameState, Side } from '../engine/types.js';
import { cardDef } from './catalog.js';
import { activateBlockReason, activatePrimed, playBlockReason, playCard, playCtx } from './play.js';
import { enumerateSequences } from './targets.js';

const PER_CARD = 200;
const TOTAL = 600;

function rescued(s: GameState, side: Side): boolean {
  if (s.result) return s.result.winner === side;
  if (s.realm || s.prompt) return false;
  const pos = buildPosition(s, 0);
  if (s.turn.moved) return !inCheck(pos, side); // the card was the move (consumesMove)
  return hasMainMove(s, side, pos);
}

function attempt(s: GameState, side: Side, run: (ctx: Ctx) => void): boolean {
  const ctx: Ctx = { s: cloneState(s), log: new EventLog(), sim: true };
  try {
    run(ctx);
  } catch (e) {
    if (e instanceof RuleError) return false;
    throw e;
  }
  return rescued(ctx.s, side);
}

export function rescuePossible(s: GameState, side: Side, _kind: 'mate' | 'stalemate'): boolean {
  let budget = TOTAL;
  for (const inst of s.players[side].hand) {
    if (playBlockReason(s, side, inst.iid) !== null) continue;
    const def = cardDef(inst.id)!;
    if (def.tags?.includes('subboard')) continue; // a realm's outcome can't be judged in advance
    const seqs = def.targets.length
      ? enumerateSequences(playCtx(s, side, def, inst.iid), def.targets, PER_CARD)
      : [[]];
    for (const picks of seqs) {
      if (budget-- <= 0) return false;
      if (attempt(s, side, (ctx) => playCard(ctx, side, inst.iid, picks))) return true;
    }
  }
  for (const pr of s.players[side].primed) {
    if (activateBlockReason(s, side, pr.iid) !== null) continue;
    const def = cardDef(pr.id)!;
    const specs = def.primed!.targets;
    const seqs = specs.length ? enumerateSequences(playCtx(s, side, def, pr.iid), specs, PER_CARD) : [[]];
    for (const picks of seqs) {
      if (budget-- <= 0) return false;
      if (attempt(s, side, (ctx) => activatePrimed(ctx, side, pr.iid, picks))) return true;
    }
  }
  return false;
}
