/** Card layer entry: registers the system hooks and every card definition. */
import { installCards } from './system.js';
import './defs/index.js';

installCards();

export * from './types.js';
export * from './anim.js';
export * from './catalog.js';
export * from './classMeta.js';
export * from './glossary.js';
export * from './targets.js';
export * from './wheel.js';
export * from './play.js';
export * from './realms.js';
export * from './rescue.js';
export * from './system.js';
export { CARD_TEXT, type CardText } from './text.js';
