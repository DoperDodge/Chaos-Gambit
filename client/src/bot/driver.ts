/**
 * Runs the bot in a 'bot' session (M9). After every change to the game it checks whether the bot
 * has to act (its move, wheel choice, prompt, Last Chance, a realm move, or an answer to a draw
 * offer) and asks the worker, which only ever gets the bot's own PlayerView. Answers are played
 * after a short minimum pause so the bot never moves faster than the eye can follow.
 */
import { create } from 'zustand';
import {
  BOT_LEVELS,
  actorOf,
  handCapacity,
  legalMovesFor,
  otherSide,
  phaseOf,
  projectFor,
  type Action,
  type BotLevelId,
  type GameConfig,
  type GameState,
  type Side,
} from '@cg/shared';
import {
  applyLocal,
  isAway,
  onLocalUpdate,
  randomSeed,
  startBotSession,
  useSession,
  type BotSeat,
} from '../app/game';
import { useLocalClock } from '../app/localClock';
import { showBanner } from '../fx/director';
import type { BotReply, BotRequest } from './protocol';

export const useBot = create<{ thinking: boolean }>(() => ({ thinking: false }));

/** The bot never answers faster than this (ms), so its moves read as moves. */
const MIN_THINK_MS = 700;
/** Thinking cap when no clock runs (ms). */
const NO_CLOCK_CAP_MS = 12_000;

let worker: Worker | null = null;
let nextId = 0;
let version = 0;
let pending: { id: number; version: number; at: number; noCards: boolean } | null = null;
let seed = randomSeed()[0]!;

function getWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('./bot.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent<BotReply>) => onReply(e.data);
  w.onerror = (e) => {
    e.preventDefault();
    if (pending) onReply({ id: pending.id, action: null, error: e.message || 'bot worker failed', ms: 0 });
  };
  worker = w;
  return w;
}

function seat(): { s: GameState; bot: BotSeat } | null {
  const st = useSession.getState();
  if (st.kind !== 'bot' || !st.local || !st.bot) return null;
  return { s: st.local, bot: st.bot };
}

/** Does the bot have to act right now? */
function botTurn(s: GameState, side: Side): boolean {
  if (s.result) return false;
  return s.drawOffer === otherSide(side) || actorOf(s) === side;
}

function setThinking(on: boolean): void {
  if (useBot.getState().thinking !== on) useBot.setState({ thinking: on });
}

function maxThinkMs(side: Side): number {
  const c = useLocalClock.getState().clock;
  if (!c || c.side !== side) return NO_CLOCK_CAP_MS;
  const left = c.msLeft - (Date.now() - c.receivedAt);
  // keep a margin for the pause, the hand-off and the animation queue
  return Math.max(300, Math.min(NO_CLOCK_CAP_MS, left - 2500));
}

function ask(noCards = false): void {
  const cur = seat();
  if (!cur) return;
  const id = ++nextId;
  pending = { id, version, at: performance.now(), noCards };
  setThinking(true);
  const req: BotRequest = {
    id,
    view: projectFor(cur.s, cur.bot.side),
    side: cur.bot.side,
    level: cur.bot.level,
    seed: (seed + version * 7919) >>> 0,
    maxMs: maxThinkMs(cur.bot.side),
    ...(noCards ? { noCards } : {}),
  };
  getWorker().postMessage(req);
}

/** Check after every change; ask the worker when the bot has something to decide. */
function kick(): void {
  version++;
  const cur = seat();
  if (!cur || isAway() || !botTurn(cur.s, cur.bot.side)) {
    pending = null;
    setThinking(false);
    return;
  }
  ask();
}

function onReply(r: BotReply): void {
  if (!pending || r.id !== pending.id || pending.version !== version) return; // stale
  const p = pending;
  const wait = Math.max(0, MIN_THINK_MS - (performance.now() - p.at));
  window.setTimeout(() => {
    if (pending !== p) return;
    pending = null;
    const cur = seat();
    if (!cur || !botTurn(cur.s, cur.bot.side)) return setThinking(false);
    const side = cur.bot.side;
    if (r.action && applyLocal(side, r.action, { quiet: true })) {
      if (r.action.t === 'DECLINE_DRAW') showBanner('Draw declined', 'The bot plays on.', 'common', 1500);
      return; // kick() has run again
    }
    // The bot's view had blanks where a hidden card made the difference: move without cards,
    // and if even that fails, take the simplest legal way out.
    if (
      !p.noCards &&
      phaseOf(cur.s) === 'main' &&
      !cur.s.turn.lastChance &&
      cur.s.drawOffer !== otherSide(side)
    )
      return ask(true);
    const fb = fallback(cur.s, side);
    if (!fb || !applyLocal(side, fb, { quiet: true })) setThinking(false);
  }, wait);
}

/** A safe legal action for the bot when its own choice can't be played. */
function fallback(s: GameState, side: Side): Action | null {
  if (s.drawOffer === otherSide(side)) return { t: 'DECLINE_DRAW' };
  switch (phaseOf(s)) {
    case 'prompt':
      return { t: 'PROMPT_RESPONSE', picks: null };
    case 'wheel':
      return {
        t: 'WHEEL_CHOICE',
        choice: s.players[side].hand.length < handCapacity(s, side) ? 'take' : 'decline',
      };
    case 'realm': {
      const m = legalMovesFor(s, side)[0];
      return m ? { t: 'REALM_MOVE', from: m.from, to: m.to } : null;
    }
    case 'extra':
      return { t: 'END_TURN' };
    case 'main': {
      if (s.turn.lastChance) return { t: 'END_LAST_CHANCE' };
      const ms = legalMovesFor(s, side);
      const m = ms[Math.floor(Math.random() * ms.length)];
      return m ? { t: 'MOVE', from: m.from, to: m.to, ...(m.promo ? { promo: m.promo } : {}) } : null;
    }
    default:
      return null;
  }
}

onLocalUpdate(kick);

export type BotColor = BotSeat['color'];

/** Start a game against the bot. `color` is the person's colour. */
export function startBotGame(config: GameConfig, level: BotLevelId, color: BotColor): void {
  const human: Side = color === 'white' ? 0 : color === 'black' ? 1 : ((randomSeed()[0]! & 1) as Side);
  const side = otherSide(human);
  const name = `${BOT_LEVELS.find((l) => l.id === level)?.name ?? 'Bot'} bot`;
  const names: [string, string] = human === 0 ? ['You', name] : [name, 'You'];
  seed = randomSeed()[0]!;
  pending = null;
  startBotSession(config, { side, level, color }, names);
}
