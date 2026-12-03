/**
 * The bot's thread (M9): searching never blocks the board or the animations. It turns the
 * player view it is sent back into a state (hidden cards stay blanks), gives it its own RNG and
 * answers with one action.
 */
import { viewToState } from '@cg/shared';
import { Searcher, decide, prepareView } from '@cg/shared/bot';
import type { BotReply, BotRequest } from './protocol';

// One transposition table for the whole session: later moves reuse earlier work.
const searcher = new Searcher(19);
const post = (m: BotReply) => (self as unknown as { postMessage(m: BotReply): void }).postMessage(m);

self.onmessage = (e: MessageEvent<BotRequest>) => {
  const { id, view, side, level, seed, maxMs, noCards } = e.data;
  const t0 = performance.now();
  try {
    const state = prepareView(viewToState(view), seed);
    const d = decide(state, side, {
      level,
      seed,
      maxMs,
      searcher,
      now: () => performance.now(),
      ...(noCards ? { noCards } : {}),
    });
    post({ id, action: d?.action ?? null, ...(d?.note ? { note: d.note } : {}), ms: performance.now() - t0 });
  } catch (err) {
    post({
      id,
      action: null,
      error: err instanceof Error ? err.message : String(err),
      ms: performance.now() - t0,
    });
  }
};
