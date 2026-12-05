/**
 * VFX engine + primitives (§11). One canvas overlays the main board; every effect is addressed by
 * board squares (or fractional cell coordinates) and drawn in board space, so it follows the
 * board's size and orientation. The requestAnimationFrame loop runs only while something is
 * showing. Particle caps: 150 on phones, 400 elsewhere; if the frame rate stays under 40 fps for
 * a second the engine drops to half the particles and no screen shake. With reduced motion every
 * primitive becomes a plain fade (no travel, no shake, no particles).
 */
import type { Side } from '@cg/shared';
import { reducedMotion, speedFactor } from '../app/settings';
import { toDisplay } from '../board/geometry';
import { spriteCanvas } from '../cards/pixel/art';

/** A board square, or a point in fractional cell units of display space (0,0 = top-left). */
export type Where = number | { x: number; y: number };

interface Geo {
  canvas: HTMLCanvasElement;
  el: HTMLElement;
  /** Index of the board on screen (0 = main board, else a realm sub-board). */
  board: number;
  w: number;
  h: number;
  orientation: Side;
  size: number;
  dpr: number;
}

interface Effect {
  start: number;
  dur: number;
  draw(g: CanvasRenderingContext2D, k: number, geo: Geo, now: number): void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  gravity: number;
  drag: number;
  glyph?: string;
  spark?: boolean;
}

let geo: Geo | null = null;
let particlesSpawned = 0;
let effects: Effect[] = [];
let particles: Particle[] = [];
let raf = 0;
let last = 0;
let quality = 1;
const frameLog: number[] = [];
const timers = new Set<number>();
const camera = {
  shake: { amp: 0, until: 0 },
  push: { scale: 1, start: 0, dur: 0 },
  spin: { deg: 0, start: 0, dur: 0 },
  fold: { deg: 0, start: 0, dur: 0 },
};

// ------------------------------------------------------------------------------- attachment

export function attachBoard(o: Omit<Geo, 'dpr'>): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  geo = { ...o, dpr };
  const px = Math.round(o.size * dpr);
  const py = Math.round((o.size / o.w) * o.h * dpr);
  if (o.canvas.width !== px) o.canvas.width = px;
  if (o.canvas.height !== py) o.canvas.height = py;
}

export function detachBoard(canvas: HTMLCanvasElement | null): void {
  if (geo && geo.canvas === canvas) {
    clearFx();
    geo = null;
  }
}

/** Which board the canvas covers (-1 = none): effects for other boards are not drawn. */
export function fxBoard(): number {
  return geo ? geo.board : -1;
}

/** Current performance tier (1 = full, 0.5 = degraded), exposed for diagnostics and tests. */
export function fxQuality(): number {
  return quality;
}

const isPhone = () => window.innerWidth < 600;
const cap = () => Math.round((isPhone() ? 150 : 400) * quality);
const off = () => speedFactor() === 0 || !geo;
const ms = (t: number) => t * speedFactor();

function center(w: Where, g: Geo): { x: number; y: number } {
  const cell = g.size / g.w;
  if (typeof w === 'number') {
    const { col, row } = toDisplay(w, g.w, g.h, g.orientation);
    return { x: (col + 0.5) * cell, y: (row + 0.5) * cell };
  }
  return { x: w.x * cell, y: w.y * cell };
}
const cellPx = (g: Geo) => g.size / g.w;

/** Board centre in cell units. */
export const MIDDLE = (): { x: number; y: number } => ({ x: (geo?.w ?? 8) / 2, y: (geo?.h ?? 8) / 2 });
/** The edge of the board on `side`'s half, in cell units (beams start there). */
export function edgeOf(side: Side): { x: number; y: number } {
  const g = geo;
  if (!g) return { x: 4, y: 8 };
  const bottom = g.orientation === side;
  return { x: g.w / 2, y: bottom ? g.h + 0.6 : -0.6 };
}
export const SKY = (): { x: number; y: number } => ({ x: (geo?.w ?? 8) / 2, y: -1.5 });

// ------------------------------------------------------------------------------- loop

let drawn = 0;
function add(e: Omit<Effect, 'start'> & { start?: number }): void {
  if (off()) return;
  drawn++;
  effects.push({ start: performance.now(), ...e });
  kick();
}
/** How many effects have been started since load (diagnostics / the e2e card sweep). */
export function fxDrawn(): number {
  return drawn + particlesSpawned;
}

/** The 2D context, or null when the browser cannot give one (low memory, blocked canvas). */
function context2d(c: HTMLCanvasElement): CanvasRenderingContext2D | null {
  try {
    return c.getContext('2d');
  } catch {
    return null;
  }
}

function kick(): void {
  if (raf || !geo) return;
  last = performance.now();
  raf = requestAnimationFrame(loop);
}

function loop(now: number): void {
  raf = 0;
  const g = geo;
  if (!g) return;
  const dt = Math.min(64, now - last);
  last = now;
  monitor(dt);
  const ctx = context2d(g.canvas);
  if (!ctx) return;
  ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
  ctx.clearRect(0, 0, g.size, (g.size / g.w) * g.h);
  effects = effects.filter((e) => {
    const k = (now - e.start) / e.dur;
    if (k < 0) return true;
    if (k >= 1) return false;
    ctx.save();
    try {
      e.draw(ctx, k, g, now);
    } catch (err) {
      // a broken effect is dropped; the frame (and the game) carries on
      console.error('[fx] effect failed', err);
      ctx.restore();
      return false;
    }
    ctx.restore();
    return true;
  });
  try {
    stepParticles(ctx, dt / 1000);
    applyCamera(g, now);
  } catch (err) {
    console.error('[fx] particles/camera failed', err);
    particles = [];
  }
  const busyCam =
    camera.shake.until > now || camera.push.dur > 0 || camera.spin.dur > 0 || camera.fold.dur > 0;
  if (effects.length || particles.length || busyCam) raf = requestAnimationFrame(loop);
  else ctx.clearRect(0, 0, g.size, (g.size / g.w) * g.h);
}

let degradedLog: number[] | null = null;
/** Adaptive quality: under 40 fps for a full second → half the particles, no shake. */
function monitor(dt: number): void {
  if (quality < 1) return;
  frameLog.push(dt);
  let sum = 0;
  for (const x of frameLog) sum += x;
  while (sum > 1000 && frameLog.length > 1) sum -= frameLog.shift()!;
  if (sum >= 900 && frameLog.length && sum / frameLog.length > 25) {
    quality = 0.5;
    degradedLog = frameLog.map((x) => Math.round(x));
    particles = particles.slice(0, cap());
  }
}
/** Frame times that triggered the degraded tier (diagnostics). */
export function fxDegradedLog(): number[] | null {
  return degradedLog;
}

function stepParticles(ctx: CanvasRenderingContext2D, dt: number): void {
  if (!particles.length) return;
  const alive: Particle[] = [];
  for (const p of particles) {
    p.life -= dt;
    if (p.life <= 0) continue;
    p.vx *= p.drag;
    p.vy = p.vy * p.drag + p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const a = Math.min(1, p.life / p.max) * (p.life > p.max * 0.85 ? (p.max - p.life) / (p.max * 0.15) : 1);
    ctx.globalAlpha = Math.max(0, Math.min(1, a));
    if (p.glyph) {
      ctx.font = `${p.size}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.glyph, p.x, p.y);
    } else if (p.spark) {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1, p.size * 0.5);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
      ctx.stroke();
    } else {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    alive.push(p);
  }
  ctx.globalAlpha = 1;
  particles = alive;
}

function applyCamera(g: Geo, now: number): void {
  const parts: string[] = [];
  if (camera.shake.until > now && quality === 1) {
    const a = camera.shake.amp * ((camera.shake.until - now) / 400);
    parts.push(`translate(${(Math.random() * 2 - 1) * a}px, ${(Math.random() * 2 - 1) * a}px)`);
  }
  if (camera.push.dur > 0) {
    const k = (now - camera.push.start) / camera.push.dur;
    if (k >= 1) camera.push.dur = 0;
    else parts.push(`scale(${1 + (camera.push.scale - 1) * Math.sin(Math.PI * Math.max(0, k))})`);
  }
  if (camera.spin.dur > 0) {
    const k = (now - camera.spin.start) / camera.spin.dur;
    if (k >= 1) camera.spin.dur = 0;
    else {
      const e = 1 - Math.pow(1 - Math.max(0, k), 3);
      parts.push(`rotate(${camera.spin.deg * (1 - e)}deg)`);
    }
  }
  if (camera.fold.dur > 0) {
    const k = (now - camera.fold.start) / camera.fold.dur;
    if (k >= 1) {
      camera.fold.dur = 0;
      g.el.style.transformOrigin = '';
    } else {
      // A 2D unfold (no perspective: cheap even when compositing falls back to software).
      const e = 1 - Math.pow(1 - Math.max(0, k), 3);
      g.el.style.transformOrigin = camera.fold.deg > 0 ? '50% 100%' : '50% 0%';
      parts.push(`scale(${0.72 + 0.28 * e}, ${0.04 + 0.96 * e})`);
    }
  }
  const tf = parts.join(' ');
  // Promote the board to its own layer only while the camera moves (will-change sparingly).
  g.el.style.willChange = tf ? 'transform' : '';
  g.el.style.transform = tf;
}

// ------------------------------------------------------------------------------- scheduling

/** Run `fn` after `t` ms of animation time (scaled by the speed setting; cleared by skip). */
export function after(t: number, fn: () => void): void {
  if (off()) return;
  const id = window.setTimeout(() => {
    timers.delete(id);
    fn();
  }, ms(t));
  timers.add(id);
}

/** Drop everything on screen (tap-to-skip, leaving the game). */
export function clearFx(): void {
  for (const id of timers) window.clearTimeout(id);
  timers.clear();
  effects = [];
  particles = [];
  camera.shake.until = 0;
  camera.push.dur = 0;
  camera.spin.dur = 0;
  camera.fold.dur = 0;
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  if (geo) {
    geo.el.style.transform = '';
    geo.el.style.willChange = '';
    geo.el.style.transformOrigin = '';
    const ctx = context2d(geo.canvas);
    ctx?.clearRect(0, 0, geo.canvas.width, geo.canvas.height);
    for (const el of geo.el.querySelectorAll('[data-fx]')) el.removeAttribute('data-fx');
    overdrive(null);
  }
}

// ------------------------------------------------------------------------------- primitives

const env = (k: number) => (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85);

/** Squares light up and fade. */
export function flash(sqs: number[], color: string, t = 500, alpha = 0.6): void {
  add({
    dur: ms(t),
    draw(g, k, geo) {
      const c = cellPx(geo);
      g.fillStyle = color;
      g.globalAlpha = alpha * (1 - k);
      for (const sq of sqs) {
        const p = center(sq, geo);
        g.fillRect(p.x - c / 2, p.y - c / 2, c, c);
      }
    },
  });
}

/** A pulsing fill over an area (zones appearing). */
export function zone(sqs: number[], color: string, t = 900): void {
  add({
    dur: ms(t),
    draw(g, k, geo) {
      const c = cellPx(geo);
      g.fillStyle = color;
      g.globalAlpha = (0.25 + 0.25 * Math.sin(k * Math.PI * 4)) * env(k);
      for (const sq of sqs) {
        const p = center(sq, geo);
        g.fillRect(p.x - c / 2 + 1, p.y - c / 2 + 1, c - 2, c - 2);
      }
      g.globalAlpha = 0.9 * env(k);
      g.strokeStyle = color;
      g.lineWidth = 2;
      for (const sq of sqs) {
        const p = center(sq, geo);
        g.strokeRect(p.x - c / 2 + 2, p.y - c / 2 + 2, c - 4, c - 4);
      }
    },
  });
}

/** An expanding shockwave ring (negative `maxR` contracts toward the point). */
export function ring(at: Where, color: string, t = 700, maxR = 1.6, width = 0.14): void {
  if (reducedMotion()) return typeof at === 'number' ? flash([at], color, t, 0.45) : undefined;
  add({
    dur: ms(t),
    draw(g, k, geo) {
      const c = cellPx(geo);
      const p = center(at, geo);
      const e = 1 - Math.pow(1 - k, 2);
      const r = maxR >= 0 ? e * maxR * c : (1 - e) * -maxR * c;
      g.strokeStyle = color;
      g.globalAlpha = 1 - k;
      g.lineWidth = Math.max(1, width * c * (1 - k * 0.7));
      g.beginPath();
      g.arc(p.x, p.y, Math.max(1, r), 0, Math.PI * 2);
      g.stroke();
    },
  });
}

export interface BurstOpts {
  speed?: number;
  gravity?: number;
  life?: number;
  size?: number;
  glyph?: string;
  /** Angle spread (radians) around `dir`; default all around. */
  spread?: number;
  dir?: number;
  spark?: boolean;
  drag?: number;
}

/** Particles flying out of a point. */
export function burst(at: Where, colors: string | string[], n = 24, o: BurstOpts = {}): void {
  if (off()) return;
  if (reducedMotion()) {
    if (typeof at === 'number') flash([at], Array.isArray(colors) ? colors[0]! : colors, 500, 0.5);
    return;
  }
  const g = geo!;
  const c = cellPx(g);
  const p = center(at, g);
  const list = Array.isArray(colors) ? colors : [colors];
  const count = Math.max(1, Math.round(n * quality));
  const room = cap() - particles.length;
  particlesSpawned++;
  for (let i = 0; i < Math.min(count, room); i++) {
    const ang =
      o.spread !== undefined
        ? (o.dir ?? -Math.PI / 2) + (Math.random() - 0.5) * o.spread
        : Math.random() * Math.PI * 2;
    const sp = (0.4 + Math.random() * 0.8) * (o.speed ?? 1) * c * 3.2;
    const life = (o.life ?? 0.8) * (0.6 + Math.random() * 0.6) * Math.max(0.4, speedFactor());
    particles.push({
      x: p.x,
      y: p.y,
      vx: Math.cos(ang) * sp,
      vy: Math.sin(ang) * sp,
      life,
      max: life,
      size: (o.size ?? 0.07) * c * (0.6 + Math.random() * 0.8) * (o.glyph ? 6 : 1),
      color: list[i % list.length]!,
      gravity: (o.gravity ?? 0.6) * c * 3,
      drag: o.drag ?? 0.96,
      ...(o.glyph ? { glyph: o.glyph } : {}),
      ...(o.spark ? { spark: true } : {}),
    });
  }
  kick();
}

/** Particles sucked in toward a point from a ring of radius `r` cells (black holes, pits). */
export function implode(at: Where, colors: string | string[], n = 24, r = 2, life = 0.9): void {
  if (off()) return;
  if (reducedMotion()) {
    if (typeof at === 'number') flash([at], Array.isArray(colors) ? colors[0]! : colors, 500, 0.5);
    return;
  }
  const g = geo!;
  const c = cellPx(g);
  const p = center(at, g);
  const list = Array.isArray(colors) ? colors : [colors];
  const count = Math.min(Math.max(1, Math.round(n * quality)), cap() - particles.length);
  const t = life * Math.max(0.4, speedFactor());
  particlesSpawned++;
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const rr = r * c * (0.7 + Math.random() * 0.5);
    const x = p.x + Math.cos(ang) * rr;
    const y = p.y + Math.sin(ang) * rr;
    particles.push({
      x,
      y,
      vx: (p.x - x) / t,
      vy: (p.y - y) / t,
      life: t,
      max: t,
      size: 0.06 * c * (0.6 + Math.random() * 0.8),
      color: list[i % list.length]!,
      gravity: 0,
      drag: 1,
    });
  }
  kick();
}

/** Embers drifting upward from squares. */
export function embers(sqs: number[], color: string | string[], n = 12): void {
  if (!sqs.length) return;
  const per = Math.max(1, Math.round(n / sqs.length));
  for (const sq of sqs.slice(0, 24))
    burst(sq, color, per, { gravity: -0.5, speed: 0.25, life: 1.1, size: 0.05, spread: 1.2 });
}

/** A bright beam (from a square / point / the sky) to a target. */
export function beam(from: Where, to: Where, color: string, t = 600, width = 0.22): void {
  if (reducedMotion()) return typeof to === 'number' ? flash([to], color, t) : undefined;
  add({
    dur: ms(t),
    draw(g, k, geo) {
      const c = cellPx(geo);
      const a = center(from, geo);
      const b = center(to, geo);
      const grow = Math.min(1, k / 0.25);
      const x = a.x + (b.x - a.x) * grow;
      const y = a.y + (b.y - a.y) * grow;
      const fade = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      g.lineCap = 'round';
      g.globalAlpha = 0.35 * fade;
      g.strokeStyle = color;
      g.lineWidth = width * c * 2.2;
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(x, y);
      g.stroke();
      g.globalAlpha = 0.95 * fade;
      g.strokeStyle = '#ffffff';
      g.lineWidth = width * c * 0.6;
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(x, y);
      g.stroke();
    },
  });
}

/** A comet flying from one point to another. */
export function trail(from: Where, to: Where, color: string, t = 500, size = 0.16): void {
  if (reducedMotion()) {
    if (typeof to === 'number') flash([to], color, t, 0.45);
    return;
  }
  add({
    dur: ms(t),
    draw(g, k, geo) {
      const c = cellPx(geo);
      const a = center(from, geo);
      const b = center(to, geo);
      const head = 1 - Math.pow(1 - k, 2);
      const tail = Math.max(0, head - 0.3);
      const hx = a.x + (b.x - a.x) * head;
      const hy = a.y + (b.y - a.y) * head;
      const grad = g.createLinearGradient(a.x + (b.x - a.x) * tail, a.y + (b.y - a.y) * tail, hx, hy);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(1, color);
      g.strokeStyle = grad;
      g.lineCap = 'round';
      g.lineWidth = size * c;
      g.beginPath();
      g.moveTo(a.x + (b.x - a.x) * tail, a.y + (b.y - a.y) * tail);
      g.lineTo(hx, hy);
      g.stroke();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(hx, hy, size * c * 0.45, 0, Math.PI * 2);
      g.fill();
    },
  });
}

/** Jagged lightning between two points (re-forks every few frames). */
export function crackle(from: Where, to: Where, color: string, t = 500): void {
  if (reducedMotion()) return typeof to === 'number' ? flash([to], color, t) : undefined;
  let pts: { x: number; y: number }[] = [];
  let stamp = 0;
  add({
    dur: ms(t),
    draw(g, k, geo, now) {
      const c = cellPx(geo);
      const a = center(from, geo);
      const b = center(to, geo);
      if (now - stamp > 45 || !pts.length) {
        stamp = now;
        pts = [a];
        const n = 7;
        for (let i = 1; i < n; i++) {
          const f = i / n;
          pts.push({
            x: a.x + (b.x - a.x) * f + (Math.random() - 0.5) * c * 0.6,
            y: a.y + (b.y - a.y) * f + (Math.random() - 0.5) * c * 0.6,
          });
        }
        pts.push(b);
      }
      g.globalAlpha = (0.6 + Math.random() * 0.4) * (1 - k);
      g.strokeStyle = color;
      g.lineWidth = Math.max(1.5, c * 0.06);
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(pts[0]!.x, pts[0]!.y);
      for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
      g.stroke();
      g.strokeStyle = '#ffffff';
      g.lineWidth = Math.max(1, c * 0.02);
      g.stroke();
    },
  });
}

/** A soft pulsing glow around a square (buffs, auras). */
export function aura(at: Where, color: string, t = 900, r = 0.75): void {
  add({
    dur: ms(t),
    draw(g, k, geo) {
      const c = cellPx(geo);
      const p = center(at, geo);
      const rr = r * c * (reducedMotion() ? 1 : 0.85 + 0.15 * Math.sin(k * Math.PI * 4));
      const grad = g.createRadialGradient(p.x, p.y, rr * 0.2, p.x, p.y, rr);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.6, color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = 0.8 * env(k);
      g.fillStyle = grad;
      g.beginPath();
      g.arc(p.x, p.y, rr, 0, Math.PI * 2);
      g.fill();
    },
  });
}

/** A rotating rune circle (rituals, time magic). */
export function sigil(at: Where, color: string, t = 1200, r = 1.2): void {
  add({
    dur: ms(t),
    draw(g, k, geo) {
      const c = cellPx(geo);
      const p = center(at, geo);
      const rr = r * c;
      const rot = reducedMotion() ? 0 : k * Math.PI;
      g.globalAlpha = 0.85 * env(k);
      g.strokeStyle = color;
      g.lineWidth = Math.max(1, c * 0.04);
      g.beginPath();
      g.arc(p.x, p.y, rr, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(p.x, p.y, rr * 0.72, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      for (let i = 0; i <= 5; i++) {
        const ang = rot + (i * 4 * Math.PI) / 5 - Math.PI / 2;
        const x = p.x + Math.cos(ang) * rr * 0.72;
        const y = p.y + Math.sin(ang) * rr * 0.72;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
      for (let i = 0; i < 8; i++) {
        const ang = -rot * 1.5 + (i * Math.PI) / 4;
        g.beginPath();
        g.moveTo(p.x + Math.cos(ang) * rr * 0.86, p.y + Math.sin(ang) * rr * 0.86);
        g.lineTo(p.x + Math.cos(ang) * rr * 1.0, p.y + Math.sin(ang) * rr * 1.0);
        g.stroke();
      }
    },
  });
}

/** A pixel sprite rising from a point (status icons, tokens, card icons). Takes an emoji or a sprite key. */
export function glyph(at: Where, icon: string, t = 900, size = 0.55): void {
  const sprite = spriteCanvas(icon);
  add({
    dur: ms(t),
    draw(g, k, geo) {
      const c = cellPx(geo);
      const p = center(at, geo);
      const rise = reducedMotion() ? 0 : k * 0.6 * c;
      const pop = reducedMotion() ? 1 : 0.85 + 0.15 * Math.min(1, k * 6);
      const s = Math.round(size * c * 1.25 * pop);
      g.globalAlpha = env(k);
      g.imageSmoothingEnabled = false;
      g.drawImage(sprite, Math.round(p.x - s / 2), Math.round(p.y - rise - s / 2), s, s);
      g.imageSmoothingEnabled = true;
    },
  });
}

/** A number or label pop (occupancy counters, roll results). */
export function pip(at: Where, text: string, color = '#fde68a'): void {
  add({
    dur: ms(800),
    draw(g, k, geo) {
      const c = cellPx(geo);
      const p = center(at, geo);
      const s = reducedMotion() ? 1 : 0.8 + 0.4 * Math.sin(Math.min(1, k * 3) * Math.PI * 0.5);
      g.globalAlpha = env(k);
      g.font = `800 ${0.34 * c * s}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = color;
      g.strokeStyle = 'rgba(0,0,0,0.6)';
      g.lineWidth = 3;
      g.strokeText(text, p.x + c * 0.25, p.y - c * 0.3);
      g.fillText(text, p.x + c * 0.25, p.y - c * 0.3);
    },
  });
}

/** Darken the whole board for a moment (Epic and Legendary plays). */
export function dim(alpha = 0.35, t = 1200): void {
  add({
    dur: ms(t),
    draw(g, k, geo) {
      g.globalAlpha = alpha * env(k);
      g.fillStyle = '#05030a';
      g.fillRect(0, 0, geo.size, (geo.size / geo.w) * geo.h);
    },
  });
}

/** A coloured vignette around the board edges. */
export function vignette(color: string, t = 1500): void {
  add({
    dur: ms(t),
    draw(g, k, geo) {
      const W = geo.size;
      const H = (geo.size / geo.w) * geo.h;
      const grad = g.createRadialGradient(
        W / 2,
        H / 2,
        Math.min(W, H) * 0.25,
        W / 2,
        H / 2,
        Math.max(W, H) * 0.75,
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, color);
      g.globalAlpha = 0.85 * env(k);
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
    },
  });
}

/** Shake the board (Epic ≤ 6 px). Skipped in degraded quality and reduced motion. */
export function shake(px = 4, t = 400): void {
  if (off() || reducedMotion() || quality < 1) return;
  camera.shake = { amp: Math.min(6, px), until: performance.now() + ms(t) };
  kick();
}

/** Camera push: the board swells a little and settles (Legendary cinematics). */
export function push(scale = 1.04, t = 900): void {
  if (off() || reducedMotion()) return;
  camera.push = { scale, start: performance.now(), dur: ms(t) };
  kick();
}

/** Spin the board from `deg` back to rest (World Spin: the pieces are already rotated). */
export function spinBoard(deg = -90, t = 1200): void {
  if (off() || reducedMotion()) return;
  camera.spin = { deg, start: performance.now(), dur: ms(t) };
  kick();
}

/**
 * Fold the board in (a realm opens: the sub-board unfolds up out of the table) or back out (the
 * realm closes: the main board drops back down into place). Reduced motion: no fold.
 */
export function foldBoard(dir: 'in' | 'out', t = 750): void {
  if (off() || reducedMotion()) return;
  camera.fold = { deg: dir === 'in' ? 78 : -78, start: performance.now(), dur: ms(t) };
  kick();
}

// ------------------------------------------------------------------------------- Overdrive (M10)

const paths = new Map<string, Path2D>();
function path2d(d: string): Path2D | null {
  if (typeof Path2D === 'undefined') return null;
  let p = paths.get(d);
  if (!p) {
    p = new Path2D(d);
    paths.set(d, p);
  }
  return p;
}

/**
 * A piece-shaped afterimage left on a square: `shape` is an SVG path in the piece's 100x100 box
 * (`pieceSilhouette`), drawn as a glowing neon ghost that fades over `t` ms. `drift` slides it
 * a little (in cells) as it fades, the way a smear trails off.
 */
export function afterimage(
  at: Where,
  shape: string,
  color: string,
  t = 1100,
  o: { alpha?: number; drift?: { x: number; y: number } } = {},
): void {
  const p2 = path2d(shape);
  if (!p2) return;
  const still = reducedMotion();
  add({
    dur: ms(t),
    draw(g, k, geo) {
      const c = cellPx(geo);
      const p = center(at, geo);
      const fade = (1 - k) * (1 - k * 0.5);
      const dx = still ? 0 : (o.drift?.x ?? 0) * c * k;
      const dy = still ? 0 : (o.drift?.y ?? 0) * c * k;
      g.translate(p.x - c / 2 + dx, p.y - c / 2 + dy);
      g.scale(c / 100, c / 100);
      g.globalAlpha = (o.alpha ?? 0.6) * fade;
      g.shadowColor = color;
      g.shadowBlur = c * 0.22;
      g.fillStyle = color;
      g.fill(p2);
      g.shadowBlur = 0;
      g.globalAlpha = Math.min(1, (o.alpha ?? 0.6) * 1.5) * fade;
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2.2;
      g.lineJoin = 'round';
      g.stroke(p2);
    },
  });
}

/** A neon segment between two squares that holds, then fades (the dash's running line). */
export function streak(from: Where, to: Where, color: string, t = 1200, width = 0.1): void {
  add({
    dur: ms(t),
    draw(g, k, geo) {
      const c = cellPx(geo);
      const a = center(from, geo);
      const b = center(to, geo);
      const grow = reducedMotion() ? 1 : Math.min(1, k / 0.12);
      const fade = k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45;
      const x = a.x + (b.x - a.x) * grow;
      const y = a.y + (b.y - a.y) * grow;
      g.lineCap = 'round';
      g.globalAlpha = 0.4 * fade;
      g.strokeStyle = color;
      g.lineWidth = width * c * 2.6;
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(x, y);
      g.stroke();
      g.globalAlpha = 0.95 * fade;
      g.strokeStyle = '#ffffff';
      g.lineWidth = Math.max(1, width * c * 0.5);
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(x, y);
      g.stroke();
    },
  });
}

/** A blade-cut across a square: one bright diagonal slash that splits and fades (a strike). */
export function slash(at: Where, color: string, t = 520, dir: 1 | -1 = 1): void {
  if (reducedMotion()) return typeof at === 'number' ? flash([at], color, t, 0.5) : undefined;
  add({
    dur: ms(t),
    draw(g, k, geo) {
      const c = cellPx(geo);
      const p = center(at, geo);
      const len = c * 0.75 * Math.min(1, k / 0.18);
      const open = c * 0.06 * Math.max(0, (k - 0.25) / 0.75);
      g.lineCap = 'round';
      for (const side of [-1, 1]) {
        g.globalAlpha = 1 - k;
        g.strokeStyle = color;
        g.lineWidth = c * 0.12 * (1 - k * 0.6);
        g.beginPath();
        g.moveTo(p.x - len * dir + side * open, p.y - len + side * open);
        g.lineTo(p.x + len * dir + side * open, p.y + len + side * open);
        g.stroke();
      }
      g.globalAlpha = 1 - k;
      g.strokeStyle = '#ffffff';
      g.lineWidth = Math.max(1, c * 0.035);
      g.beginPath();
      g.moveTo(p.x - len * dir, p.y - len);
      g.lineTo(p.x + len * dir, p.y + len);
      g.stroke();
    },
  });
}

/**
 * The world slows (Overdrive): the board drains of colour behind a scanline veil and every piece
 * but the dasher greys out (CSS on `[data-overdrive]` / `[data-dasher]`). `null` turns it off.
 */
export function overdrive(dasher: number | null): void {
  const g = geo;
  if (!g) return;
  for (const el of g.el.querySelectorAll('[data-dasher]')) el.removeAttribute('data-dasher');
  if (dasher === null || off()) {
    delete g.el.dataset.overdrive;
    return;
  }
  g.el.dataset.overdrive = reducedMotion() ? 'still' : 'on';
  g.el.querySelector<HTMLElement>(`[data-pid="${dasher}"]`)?.setAttribute('data-dasher', '');
}

export type PieceAnim = 'shake' | 'drop' | 'pop' | 'spin' | 'glow';

/** Run a CSS animation on a piece element (`[data-pid]` in the board). */
export function pieceFx(pid: number, kind: PieceAnim, t = 600, tries = 3): void {
  if (off() || reducedMotion() || !geo) return;
  const el = geo.el.querySelector<HTMLElement>(`[data-pid="${pid}"]`);
  if (!el) {
    // A piece that just appeared is rendered on the next frame.
    if (tries > 0) requestAnimationFrame(() => pieceFx(pid, kind, t, tries - 1));
    return;
  }
  el.dataset.fx = kind;
  el.style.setProperty('--fx-ms', `${Math.round(ms(t))}ms`);
  after(t, () => {
    if (el.dataset.fx === kind) el.removeAttribute('data-fx');
  });
}

/** Squares of the whole board in display order (for global effects). */
export function allSquares(): number[] {
  const g = geo;
  return g ? Array.from({ length: g.w * g.h }, (_, i) => i) : [];
}

/** Display-space point of a square (for callers composing their own paths). */
export function pointOf(sq: number): { x: number; y: number } {
  const g = geo;
  if (!g) return { x: 0, y: 0 };
  const { col, row } = toDisplay(sq, g.w, g.h, g.orientation);
  return { x: col + 0.5, y: row + 0.5 };
}

/**
 * Offset in CSS px of a square's centre from the middle of the viewport, for the flying-card
 * layer (played cards shrink into their target, set cards into their trap square).
 */
export function screenOffsetOf(sq: number): { x: number; y: number } | null {
  const g = geo;
  if (!g || sq < 0 || sq >= g.w * g.h) return null;
  const r = g.canvas.getBoundingClientRect();
  if (!r.width) return null;
  const { col, row } = toDisplay(sq, g.w, g.h, g.orientation);
  return {
    x: r.left + ((col + 0.5) * r.width) / g.w - window.innerWidth / 2,
    y: r.top + ((row + 0.5) * r.height) / g.h - window.innerHeight / 2,
  };
}

/** Offset in CSS px of the board's centre from the middle of the viewport (where cards land). */
export function boardCenterOffset(): { x: number; y: number } | null {
  const g = geo;
  if (!g) return null;
  const r = g.canvas.getBoundingClientRect();
  if (!r.width) return null;
  return {
    x: r.left + r.width / 2 - window.innerWidth / 2,
    y: r.top + r.height / 2 - window.innerHeight / 2,
  };
}

/** Number of live particles (diagnostics / perf tests). */
export function particleCount(): number {
  return particles.length;
}
