/**
 * Dev-only hooks (loaded from main.tsx in `vite dev` only, never in production builds): the e2e
 * animation spec drives the sandbox through `window.__cg` to play chosen cards and to read VFX
 * diagnostics for the performance check.
 */
import {
  actorOf,
  allCards,
  apply,
  cardDef,
  cloneState,
  enumerateSequences,
  EventLog,
  eventsFor,
  playCtx,
  projectFor,
  spinWheel,
  type Side,
  type WheelKind,
} from '@cg/shared';
import { pushUpdate, resetDisplay, skipAnimations, useDisplay } from '../fx/director';
import { cardFxShown } from '../fx/CardFx';
import { fxDegradedLog, fxDrawn, fxQuality, particleCount } from '../fx/vfx';
import { setSandboxState, useSession } from './game';
import { go } from './router';
import { PREVIEW_POSITIONS, previewStart, type PreviewPosition } from './preview';

export interface ResetOpts extends PreviewPosition {
  seed?: number;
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
  /** The Codex preview's test positions (the card sweep tries them in order). */
  positions(): PreviewPosition[];
}

declare global {
  interface Window {
    __cg?: DevTools;
  }
}

export function installDevtools(): void {
  window.__cg = {
    reset({ seed = 7, ...pos } = {}) {
      go({ name: 'sandbox' });
      const s = previewStart(pos, seed);
      if (typeof s === 'string') return s;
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
    positions: () => PREVIEW_POSITIONS.map((p) => ({ ...p })),
  };
}
