/** The bot (M9): `@cg/shared/bot`. Kept out of the main entry so only the bot's worker bundles it. */
export { BOT_LEVELS, botLevel, type BotLevel, type BotLevelId } from './levels.js';
export { botView, decide, prepareView, type BotDecision, type BotOptions } from './brain.js';
export { Searcher, MATE, moveCode, type SearchLimits, type SearchResult } from './search.js';
export { SearchPos } from './searchpos.js';
export { evaluate } from './eval.js';
