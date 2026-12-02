/**
 * Dev-only hooks (loaded from main.tsx in `vite dev` only, never in production builds): the e2e
 * animation spec drives the sandbox through `window.__cg` to play chosen cards and to read VFX
 * diagnostics for the performance check.
 */
import {
  actorOf,
  addStatus,
  allCards,
  apply,
  cardDef,
  cloneState,
  createGame,
  enumerateSequences,
  EventLog,
  eventsFor,
  makeConfig,
  parseSq,
  playCtx,
  projectFor,
  seedFromInt,
  spinWheel,
  type GameState,
  type PieceType,
  type Side,
  type WheelKind,
} from '@cg/shared';
import { pushUpdate, resetDisplay, skipAnimations, useDisplay } from '../fx/director';
import { cardFxShown } from '../fx/CardFx';
import { fxDegradedLog, fxDrawn, fxQuality, particleCount } from '../fx/vfx';
import { setSandboxState, useSession } from './game';
import { go } from './router';

export interface ResetOpts {
  fen?: string;
  seed?: number;
  /**
   * Add what situational cards need: captured pieces on both sides, Frozen/Marked pieces, an
   * enemy face-down card and a spare card in hand.
   */
  rich?: boolean;
  /** Moves to play first ("e2e4"), for cards that look at history (Time Rewind, Take Back...). */
  moves?: string[];
}

export interface DevTools {
  /** Open the sandbox on a fresh game with a fixed seed. */
  reset(o?: ResetOpts): string | null;
  /**
   * Give `id` to the side to move and play it on its first legal target sequence. With `as`, the
   * play is shown to that side (as = the other side: the opponent's card reveal).
   */
  play(id: string, pick?: number, as?: Side): string | null;
  /** Spin a wheel for `side` (default: the side to move), seen by the side to move. */
  spin(side?: Side, kind?: WheelKind): string | null;
  /** Is the animation director still playing beats? */
  busy(): boolean;
  /** Tap-to-skip. */
  skip(): void;
  fx(): { quality: number; particles: number; degraded: number[] | null; drawn: number; cards: number };
  /** Ids of every card, for sweeps. */
  cards(): string[];
}

declare global {
  interface Window {
    __cg?: DevTools;
  }
}

export function installDevtools(): void {
  window.__cg = {
    reset({ fen, seed = 7, rich = false, moves = [] } = {}) {
      go({ name: 'sandbox' });
      let s = createGame(makeConfig('normal', { wheelEvery: 0, redrawEvery: 0 }), seedFromInt(seed), {
        ...(fen ? { fen } : {}),
      });
      for (const m of moves) {
        const r = apply(s, s.turn.side, {
          t: 'MOVE',
          from: parseSq(m.slice(0, 2)),
          to: parseSq(m.slice(2, 4)),
        });
        if (!r.ok) return `${m}: ${r.error}`;
        s = r.state;
      }
      if (rich) enrich(s);
      useSession.setState({
        kind: 'sandbox',
        history: [],
        lastEvents: [],
        log: [],
        names: ['White', 'Black'],
      });
      setSandboxState(s, { keepHistory: true });
      return null;
    },
    play(id, pick = 0, as) {
      const st = useSession.getState();
      const s0 = st.local;
      const def = cardDef(id);
      if (!s0 || !def) return 'no game or unknown card';
      const s = cloneState(s0);
      const side = s.turn.side as Side;
      const iid = s.nextId++;
      s.players[side].hand.push({ iid, id, got: s.turn.seq });
      setSandboxState(s);
      const seqs = def.targets.length
        ? enumerateSequences(playCtx(s, side, def, iid), def.targets, pick + 1)
        : [[]];
      const picks = seqs[Math.min(pick, seqs.length - 1)];
      if (!picks) return 'no legal targets';
      if (as === undefined) {
        useSession.getState().send({ t: 'PLAY_CARD', iid, picks });
        return useSession.getState().error;
      }
      const r = apply(s, side, { t: 'PLAY_CARD', iid, picks });
      if (!r.ok) return r.error;
      resetDisplay(projectFor(s, as));
      const view = projectFor(r.state, as);
      useSession.setState({ local: r.state, view });
      pushUpdate(view, eventsFor(r.state, as, r.events));
      return null;
    },
    spin(side, kind = 'normal') {
      const s0 = useSession.getState().local;
      if (!s0) return 'no game';
      const s = cloneState(s0);
      const who = (side ?? s.turn.side) as Side;
      const log = new EventLog();
      spinWheel({ s, log }, who, { how: 'sandbox', kind });
      s.v++;
      const viewer = (actorOf(s) ?? s.turn.side) as Side;
      useSession.setState({ local: s, view: projectFor(s, viewer) });
      pushUpdate(projectFor(s, viewer), eventsFor(s, viewer, log.list));
      return null;
    },
    busy: () => useDisplay.getState().busy,
    skip: () => skipAnimations(),
    fx: () => ({
      quality: fxQuality(),
      particles: particleCount(),
      degraded: fxDegradedLog(),
      drawn: fxDrawn(),
      cards: cardFxShown(),
    }),
    cards: () => allCards().map((c) => c.id),
  };
}

/** Give both sides a history: captures, statuses, a face-down card, a spare card in hand. */
function enrich(s: GameState): void {
  const ctx = { s, log: new EventLog() };
  for (const side of [0, 1] as const)
    for (const type of ['Q', 'N', 'B', 'R', 'P'] as PieceType[])
      s.players[side].captured.push({
        id: s.nextId++,
        type,
        color: side,
        origin: 0,
        fate: 'captured',
        seq: 0,
      });
  const at = (name: string) => s.pieces.find((p) => p.board === 0 && p.sq === parseSq(name));
  const mark = (name: string, k: 'frozen' | 'marked', by: Side) => {
    const p = at(name);
    if (p) addStatus(ctx, p, k, { n: 3, by, force: true });
  };
  mark('f6', 'marked', 0);
  mark('c6', 'frozen', 0);
  mark('f3', 'frozen', 1);
  mark('c3', 'marked', 1);
  s.players[1].faceDown.push({ iid: s.nextId++, id: 'CTR-C01', born: 0, n: -1 });
  s.players[0].faceDown.push({ iid: s.nextId++, id: 'CTR-C01', born: 0, n: -1 });
  s.players[0].hand.push({ iid: s.nextId++, id: 'EFF-C01', got: 0 });
  s.players[1].hand.push({ iid: s.nextId++, id: 'EFF-C01', got: 0 });
}
