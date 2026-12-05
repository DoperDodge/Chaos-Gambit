/**
 * No Limits' Overdrive (M10). A dash never plays out live: the whole run arrives as one move, and
 * both players watch it replayed in Overdrive. The world drains of colour and slows, the piece
 * blinks through every step of its path, and each square it leaves keeps a neon afterimage that
 * fades after it, in spectrum order. Strikes hit-stop with a blade-cut. Then time snaps back.
 *
 * Wraps the director's PIECE_MOVED / PIECE_CAPTURED beats: a move with a `path` becomes this
 * sequence, and the captures it makes are timed to the steps that strike (not the first frame).
 */
import type { GameEvent, PieceView } from '@cg/shared';
import { reducedMotion } from '../app/settings';
import { SPECTRUM } from '../board/dash';
import { pieceSilhouette } from '../board/PieceSvg';
import { beatBuilder, patchPiece, registerBeat, removePiece, type Beat } from './director';
import { sfx } from './sfx';
import * as vfx from './vfx';

type Dash = Extract<GameEvent, { t: 'PIECE_MOVED' }> & { path: number[] };

const KICK_MS = 380;
const STEP_MS = 115;
const STRIKE_MS = 230;
const SNAP_MS = 420;
/** How long an afterimage lingers: long enough that the whole trail is on screen at the end. */
const GHOST_MS = 1500;

const isDash = (e: GameEvent | undefined): e is Dash =>
  !!e && e.t === 'PIECE_MOVED' && Array.isArray(e.path) && e.path.length > 0;

function pieceAt(
  view: { pieces: PieceView[] },
  board: number,
  sq: number,
  not: number,
): PieceView | undefined {
  return view.pieces.find((p) => p.board === board && p.sq === sq && p.id !== not);
}

const diag = (w: number, a: number, b: number) =>
  Math.abs((a % w) - (b % w)) === 1 && Math.abs(((a / w) | 0) - ((b / w) | 0)) === 1;

function dashBeats(ev: Dash): Beat[] {
  const here = vfx.fxBoard() === ev.board;
  const path = ev.path;
  const shape = pieceSilhouette(ev.type);
  const w = 8;
  if (reducedMotion()) {
    // No travel: the piece is simply there, its route lit for a moment.
    return [
      {
        ms: 320,
        start(d) {
          for (const q of path) {
            const v = pieceAt(d.view, ev.board, q, ev.pid);
            if (v) d.dying.add(v.id);
          }
          patchPiece(d, ev.pid, { sq: ev.to, board: ev.board, moved: true });
          if (here) {
            vfx.overdrive(ev.pid);
            vfx.flash([ev.from, ...path], '#39ff88', 700, 0.35);
          }
          sfx(ev.capture ? 'capture' : 'move');
        },
        end(d) {
          for (const q of path) {
            const v = pieceAt(d.view, ev.board, q, ev.pid);
            if (v) removePiece(d, v.id);
          }
          if (here) vfx.overdrive(null);
        },
      },
    ];
  }

  const beats: Beat[] = [];
  // 1. Time stops: the world drains, a shock ring folds in on the runner.
  beats.push({
    ms: KICK_MS,
    start() {
      if (!here) return;
      vfx.overdrive(ev.pid);
      sfx('overdrive');
      vfx.ring(ev.from, '#39ff88', KICK_MS, -1.8, 0.1);
      vfx.ring(ev.from, '#22e3ff', KICK_MS + 120, -2.6, 0.06);
      vfx.flash([ev.from], '#d9fff0', 240, 0.55);
      vfx.push(1.025, KICK_MS + path.length * STEP_MS);
    },
  });
  // 2. The run: one beat per step, an afterimage left on every square it leaves.
  let prev = ev.from;
  path.forEach((sq, i) => {
    const from = prev;
    prev = sq;
    const strike = diag(w, from, sq) && (i === 0 || i === path.length - 1);
    const hue = SPECTRUM[i % SPECTRUM.length]!;
    let victim: number | null = null;
    beats.push({
      ms: strike ? STRIKE_MS : STEP_MS,
      start(d) {
        if (strike) {
          const v = pieceAt(d.view, ev.board, sq, ev.pid);
          if (v) {
            victim = v.id;
            d.dying.add(v.id);
          }
        }
        patchPiece(d, ev.pid, { sq, board: ev.board, moved: true });
        if (!here) return;
        // screen directions (the board may be turned): ghosts smear back the way it came
        const a = vfx.pointOf(from);
        const b = vfx.pointOf(sq);
        const back = { x: (a.x - b.x) * 0.14, y: (a.y - b.y) * 0.14 };
        vfx.afterimage(from, shape, hue, GHOST_MS - i * 60, { alpha: 0.62, drift: back });
        vfx.afterimage(from, shape, SPECTRUM[(i + 3) % SPECTRUM.length]!, 420, { alpha: 0.35 });
        vfx.streak(from, sq, hue, GHOST_MS - i * 60, 0.07);
        if (strike) {
          sfx('slash');
          vfx.slash(sq, '#ff3fd2', 560, b.x > a.x === b.y > a.y ? 1 : -1);
          vfx.flash([sq], '#ffffff', 220, 0.8);
          vfx.burst(sq, ['#ffffff', '#ff3fd2', '#39ff88', '#22e3ff'], 26, { spark: true, speed: 1.6 });
          vfx.shake(4, 220);
        } else sfx('step');
      },
      end(d) {
        if (victim !== null) removePiece(d, victim);
      },
    });
  });
  // 3. Time snaps back: colour floods in from where it stopped.
  beats.push({
    ms: SNAP_MS,
    start() {
      if (!here) return;
      vfx.overdrive(null);
      sfx('snap');
      vfx.afterimage(ev.to, shape, '#ffffff', 360, { alpha: 0.7 });
      vfx.ring(ev.to, '#39ff88', 520, 1.9, 0.12);
      vfx.ring(ev.to, '#ffd84a', 620, 2.8, 0.05);
      vfx.burst(ev.to, SPECTRUM, 22, { speed: 1.1, life: 0.7 });
    },
  });
  return beats;
}

// ----- wrap the default chess beats ---------------------------------------------------------

const baseMoved = beatBuilder('PIECE_MOVED');
registerBeat('PIECE_MOVED', (ev, ctx) => (isDash(ev) ? dashBeats(ev) : (baseMoved?.(ev, ctx) ?? null)));

const baseCaptured = beatBuilder('PIECE_CAPTURED');
registerBeat('PIECE_CAPTURED', (ev, ctx) => {
  if (ev.t !== 'PIECE_CAPTURED') return null;
  // A dash's strike: the step that makes it takes the piece off (see `dashBeats`).
  const dash = ctx.rest.find(isDash);
  if (dash && dash.board === ev.board && dash.path.includes(ev.sq)) return null;
  return baseCaptured?.(ev, ctx) ?? null;
});
