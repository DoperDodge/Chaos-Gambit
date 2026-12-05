/**
 * Wire protocol (§9), versioned `v: 1`. Client -> server messages are validated with zod on the
 * server (never trust the client); server -> client messages are typed only.
 */
import { z } from 'zod';
import type { Action } from '../engine/actions.js';
import type { GameEvent } from '../engine/events.js';
import type { PlayerView } from '../engine/project.js';
import type { GameResult, Side } from '../engine/types.js';
import { MODES, MODE_IDS } from '../cards/modes.js';

export const PROTOCOL_V = 1 as const;

/** 5 chars from an alphabet without look-alikes (§9). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/;

export const MAX_NAME = 20;
export const MAX_PAYLOAD = 16 * 1024;

const sq = z.number().int().min(0).max(255);
const pieceType = z.enum(['P', 'N', 'B', 'R', 'Q', 'K', 'D']);
const promo = z.enum(['N', 'B', 'R', 'Q']);

export const PickSchema = z.discriminatedUnion('k', [
  z.object({ k: z.literal('piece'), id: z.number().int().min(0) }),
  z.object({ k: z.literal('sq'), sq }),
  z.object({ k: z.literal('area'), sq }),
  z.object({ k: z.literal('line'), axis: z.enum(['rank', 'file']), i: z.number().int().min(0).max(15) }),
  z.object({ k: z.literal('squares'), sqs: z.array(sq).max(16) }),
  z.object({ k: z.literal('type'), t: pieceType }),
  z.object({ k: z.literal('card'), iid: z.number().int().min(0) }),
  z.object({ k: z.literal('cap'), i: z.number().int().min(0).max(63) }),
  z.object({ k: z.literal('choice'), i: z.number().int().min(0).max(31) }),
]);
const picks = z.array(PickSchema).max(12);

export const ActionSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('MOVE'), from: sq, to: sq, promo: promo.optional() }),
  z.object({ t: z.literal('DASH'), from: sq, path: z.array(sq).min(1).max(7) }),
  z.object({ t: z.literal('END_TURN') }),
  z.object({ t: z.literal('PLAY_CARD'), iid: z.number().int().min(0), picks }),
  z.object({ t: z.literal('ACTIVATE_PRIMED'), iid: z.number().int().min(0), picks }),
  z.object({
    t: z.literal('WHEEL_CHOICE'),
    choice: z.enum(['take', 'decline', 'reroll', 'swap']),
    swap: z.number().int().min(0).optional(),
  }),
  z.object({ t: z.literal('REDRAW') }),
  z.object({ t: z.literal('DISCARD_SET'), iid: z.number().int().min(0) }),
  z.object({ t: z.literal('PROMPT_RESPONSE'), picks: picks.nullable() }),
  z.object({ t: z.literal('REALM_MOVE'), from: sq, to: sq }),
  z.object({ t: z.literal('END_LAST_CHANCE') }),
  z.object({ t: z.literal('RESIGN') }),
  z.object({ t: z.literal('OFFER_DRAW') }),
  z.object({ t: z.literal('ACCEPT_DRAW') }),
  z.object({ t: z.literal('DECLINE_DRAW') }),
]);

/** Actions a client may send (system actions like TIMEOUT/FORFEIT are server-only). */
export type PlayerAction = z.infer<typeof ActionSchema>;
export function isPlayerAction(a: Action): a is PlayerAction {
  return a.t !== 'TIMEOUT' && a.t !== 'FORFEIT';
}

// Compile-time guarantee that everything the schema accepts is an engine Action.
type _ActionCheck = z.infer<typeof ActionSchema> extends Action ? true : never;
const _actionCheck: _ActionCheck = true;
void _actionCheck;

export const LobbySettingsSchema = z.object({
  mode: z.enum(MODE_IDS),
  color: z.enum(['random', 'white', 'black']),
  timer: z.union([z.literal(0), z.literal(30), z.literal(60), z.literal(120)]),
  disableLegendary: z.boolean(),
  /** M9: turn the Mythic rarity (Parry Terry, Bounce Back) off. */
  disableMythic: z.boolean(),
  public: z.boolean(),
});
export type LobbySettings = z.infer<typeof LobbySettingsSchema>;

export const DEFAULT_LOBBY_SETTINGS: LobbySettings = {
  mode: 'normal',
  color: 'random',
  timer: 0,
  disableLegendary: false,
  disableMythic: false,
  public: false,
};

/** A mode's own settings win over the lobby's (Blitz always plays 30 s per move). */
export function normalizeLobbySettings(settings: LobbySettings): LobbySettings {
  const fixed = MODES.find((m) => m.id === settings.mode)?.fixed;
  const timer = fixed?.timer;
  if (timer === 0 || timer === 30 || timer === 60 || timer === 120) return { ...settings, timer };
  return settings;
}

const name = z
  .string()
  .trim()
  .min(1)
  .max(MAX_NAME)
  .refine((v) => !/[<>]/.test(v) && ![...v].some((c) => c.charCodeAt(0) < 32), 'invalid characters');
const code = z.string().trim().toUpperCase().regex(CODE_RE);
const token = z.string().regex(/^[0-9a-f]{32}$/);

export const ClientMsgSchema = z.discriminatedUnion('t', [
  z.object({ v: z.literal(PROTOCOL_V), t: z.literal('hello'), name, token: token.optional() }),
  z.object({ v: z.literal(PROTOCOL_V), t: z.literal('rename'), name }),
  z.object({
    v: z.literal(PROTOCOL_V),
    t: z.literal('lobby.create'),
    settings: LobbySettingsSchema.partial().optional(),
  }),
  z.object({ v: z.literal(PROTOCOL_V), t: z.literal('lobby.join'), code }),
  z.object({ v: z.literal(PROTOCOL_V), t: z.literal('lobby.leave') }),
  z.object({
    v: z.literal(PROTOCOL_V),
    t: z.literal('lobby.settings'),
    patch: LobbySettingsSchema.partial(),
  }),
  z.object({ v: z.literal(PROTOCOL_V), t: z.literal('lobby.ready'), ready: z.boolean() }),
  z.object({ v: z.literal(PROTOCOL_V), t: z.literal('lobby.start') }),
  z.object({ v: z.literal(PROTOCOL_V), t: z.literal('lobby.list') }),
  z.object({
    v: z.literal(PROTOCOL_V),
    t: z.literal('game.action'),
    expectedVersion: z.number().int().min(0),
    action: ActionSchema,
  }),
  z.object({ v: z.literal(PROTOCOL_V), t: z.literal('game.resign') }),
  z.object({
    v: z.literal(PROTOCOL_V),
    t: z.literal('game.draw'),
    op: z.enum(['offer', 'accept', 'decline']),
  }),
  z.object({ v: z.literal(PROTOCOL_V), t: z.literal('game.rematch') }),
  z.object({ v: z.literal(PROTOCOL_V), t: z.literal('game.emote'), emote: z.number().int().min(0).max(7) }),
  z.object({ v: z.literal(PROTOCOL_V), t: z.literal('ping'), ts: z.number().optional() }),
]);
export type ClientMsg = z.infer<typeof ClientMsgSchema>;

// ---------------------------------------------------------------------------------------------
// Server -> client
// ---------------------------------------------------------------------------------------------

export interface LobbyPlayerView {
  id: string;
  name: string;
  ready: boolean;
  connected: boolean;
  host: boolean;
}

export interface LobbyView {
  code: string;
  settings: LobbySettings;
  players: LobbyPlayerView[];
  status: 'waiting' | 'playing' | 'finished';
  you: string;
}

export interface PublicLobby {
  code: string;
  host: string;
  mode: LobbySettings['mode'];
  timer: number;
  players: number;
}

export interface ClockView {
  /** Side whose clock runs. */
  side: Side;
  /** Milliseconds left for the current decision (server time at send). */
  msLeft: number;
  /** What the clock is for: 'move', 'wheel' (Swap/Decline), 'lastChance', 'prompt', 'realm'. */
  kind: string;
  paused?: boolean;
}

export interface PresenceView {
  /** Opponent disconnected: ms until forfeit (null = connected). */
  opponentGoneMs: number | null;
}

export interface GameMeta {
  code: string;
  seat: Side;
  names: [string, string];
  rematchVotes: Side[];
}

export type ServerMsg =
  | { v: 1; t: 'welcome'; playerId: string; token: string; name: string }
  | { v: 1; t: 'lobby.state'; lobby: LobbyView }
  | { v: 1; t: 'lobby.left'; reason: string }
  | { v: 1; t: 'lobby.list'; lobbies: PublicLobby[] }
  | { v: 1; t: 'game.start'; meta: GameMeta; view: PlayerView; clock: ClockView | null }
  | {
      v: 1;
      t: 'game.update';
      version: number;
      view: PlayerView;
      events: GameEvent[];
      clock: ClockView | null;
      meta: GameMeta;
    }
  | { v: 1; t: 'game.presence'; presence: PresenceView }
  | { v: 1; t: 'game.over'; result: GameResult; reveal: PlayerView }
  | { v: 1; t: 'game.emote'; side: Side; emote: number }
  | { v: 1; t: 'game.error'; code: string; message: string }
  | { v: 1; t: 'error'; code: string; message: string }
  | { v: 1; t: 'pong'; ts?: number; now: number };

export function parseClientMsg(raw: string): { ok: true; msg: ClientMsg } | { ok: false; error: string } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'invalid JSON' };
  }
  const r = ClientMsgSchema.safeParse(data);
  if (!r.success)
    return { ok: false, error: r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
  return { ok: true, msg: r.data };
}

export const EMOTES = ['👍', '😮', '😅', '🔥', '🤝', '😈', '🎲', 'GG'] as const;
