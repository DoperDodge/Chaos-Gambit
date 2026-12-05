/**
 * Bot-vs-bot games on the real engine (M9). Each side decides on its own `botView` (never the
 * real state) and the real reducer has to accept every decision. A card choice can still trip
 * over something hidden from the bot; then it retries without cards, as the client does.
 */
import {
  actorOf,
  apply,
  createGame,
  makeConfig,
  otherSide,
  phaseOf,
  seedFromInt,
  type GameConfig,
  type GameState,
  type ModeId,
  type Side,
} from '../../src/index.js';
import { Searcher, botView, decide, type BotLevelId } from '../../src/bot/index.js';

export interface BotGameReport {
  decisions: number;
  /** Decisions the real game refused (after the no-cards retry): always a bug. */
  rejected: string[];
  /** The bot had nothing to do although it was its turn. */
  stuck: string[];
  cardsTried: number;
  cardRejects: number;
  cardsByLevel: Record<string, number>;
  state: GameState;
}

export function playBotGame(o: {
  mode: ModeId;
  levels: [BotLevelId, BotLevelId];
  seed: number;
  maxDecisions?: number;
  config?: Partial<GameConfig>;
}): BotGameReport {
  let s = createGame(makeConfig(o.mode, o.config), seedFromInt(o.seed));
  const searchers = [new Searcher(16), new Searcher(16)];
  const rep: BotGameReport = {
    decisions: 0,
    rejected: [],
    stuck: [],
    cardsTried: 0,
    cardRejects: 0,
    cardsByLevel: {},
    state: s,
  };
  for (let n = 0; n < (o.maxDecisions ?? 200) && !s.result; n++) {
    const side: Side | null = s.drawOffer !== null ? otherSide(s.drawOffer) : actorOf(s);
    if (side === null) break;
    const ask = (noCards: boolean) =>
      decide(botView(s, side, o.seed + n), side, {
        level: o.levels[side],
        seed: o.seed * 31 + n,
        searcher: searchers[side],
        noCards,
      });
    let d = ask(false);
    if (!d) {
      rep.stuck.push(`side ${side} in ${phaseOf(s)} at ply ${s.turn.ply}`);
      break;
    }
    const isCard = d.action.t === 'PLAY_CARD' || d.action.t === 'ACTIVATE_PRIMED';
    if (isCard) {
      rep.cardsTried++;
      rep.cardsByLevel[o.levels[side]] = (rep.cardsByLevel[o.levels[side]] ?? 0) + 1;
    }
    let r = apply(s, side, d.action);
    if (!r.ok && isCard) {
      rep.cardRejects++;
      d = ask(true);
      if (d) r = apply(s, side, d.action);
    }
    if (!r.ok || !d) {
      rep.rejected.push(`${JSON.stringify(d?.action)} in ${phaseOf(s)}: ${r.ok ? 'no decision' : r.error}`);
      break;
    }
    s = r.state;
    rep.decisions++;
  }
  rep.state = s;
  return rep;
}
