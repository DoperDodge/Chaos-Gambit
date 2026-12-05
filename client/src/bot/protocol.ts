import type { Action, BotLevelId, PlayerView, Side } from '@cg/shared';

/** Main thread -> bot worker. The bot only ever gets the view its side is allowed to see. */
export interface BotRequest {
  id: number;
  view: PlayerView;
  side: Side;
  level: BotLevelId;
  seed: number;
  /** Most it may think for this decision (Blitz clock), ms. */
  maxMs: number;
  noCards?: boolean;
}

export interface BotReply {
  id: number;
  action: Action | null;
  note?: string;
  error?: string;
  ms: number;
}
