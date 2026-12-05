/**
 * Sound hooks (§11: audio is a stretch, the hooks exist now). Small synthesized blips through Web
 * Audio so there are no audio assets to license. The context is unlocked on the first tap (iOS).
 */
import { useSettings } from '../app/settings';

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!useSettings.getState().sound) return null;
  try {
    if (!ctx) {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Call from the first user gesture so iOS allows playback later. */
export function unlockAudio(): void {
  const a = audio();
  if (!a) return;
  const b = a.createBuffer(1, 1, 22050);
  const src = a.createBufferSource();
  src.buffer = b;
  src.connect(a.destination);
  src.start(0);
}

interface Tone {
  f: number;
  to?: number;
  ms: number;
  type?: OscillatorType;
  gain?: number;
  delay?: number;
}

const SOUNDS: Record<string, Tone[]> = {
  move: [{ f: 420, to: 300, ms: 70, type: 'triangle', gain: 0.18 }],
  capture: [
    { f: 260, to: 120, ms: 110, type: 'square', gain: 0.1 },
    { f: 600, to: 200, ms: 60, type: 'triangle', gain: 0.1, delay: 20 },
  ],
  castle: [
    { f: 380, to: 300, ms: 60, type: 'triangle', gain: 0.16 },
    { f: 380, to: 300, ms: 60, type: 'triangle', gain: 0.16, delay: 90 },
  ],
  check: [{ f: 880, to: 660, ms: 140, type: 'sawtooth', gain: 0.06 }],
  promote: [
    { f: 523, ms: 80, type: 'triangle', gain: 0.12 },
    { f: 784, ms: 120, type: 'triangle', gain: 0.12, delay: 80 },
  ],
  destroy: [{ f: 180, to: 60, ms: 220, type: 'sawtooth', gain: 0.09 }],
  gameover: [
    { f: 392, ms: 160, type: 'triangle', gain: 0.14 },
    { f: 523, ms: 160, type: 'triangle', gain: 0.14, delay: 150 },
    { f: 784, ms: 320, type: 'triangle', gain: 0.14, delay: 300 },
  ],
  draw: [
    { f: 440, ms: 160, type: 'sine', gain: 0.12 },
    { f: 440, ms: 220, type: 'sine', gain: 0.12, delay: 180 },
  ],
  card: [{ f: 660, to: 990, ms: 120, type: 'triangle', gain: 0.1 }],
  tick: [{ f: 1400, ms: 18, type: 'square', gain: 0.04 }],
  land: [
    { f: 523, ms: 100, type: 'triangle', gain: 0.12 },
    { f: 659, ms: 100, type: 'triangle', gain: 0.12, delay: 70 },
    { f: 1046, ms: 220, type: 'triangle', gain: 0.12, delay: 140 },
  ],
  cancel: [{ f: 300, to: 90, ms: 260, type: 'square', gain: 0.08 }],
  trap: [{ f: 150, to: 600, ms: 160, type: 'sawtooth', gain: 0.08 }],
  // M9: a Mythic off the wheel (a rising prism arpeggio) and a parry (a bright steel clang).
  mythic: [
    { f: 523, ms: 120, type: 'triangle', gain: 0.12 },
    { f: 659, ms: 120, type: 'triangle', gain: 0.12, delay: 80 },
    { f: 784, ms: 120, type: 'triangle', gain: 0.12, delay: 160 },
    { f: 1046, ms: 160, type: 'triangle', gain: 0.12, delay: 240 },
    { f: 1568, ms: 420, type: 'sine', gain: 0.1, delay: 330 },
    { f: 2093, ms: 520, type: 'sine', gain: 0.06, delay: 420 },
  ],
  parry: [
    { f: 1900, to: 1400, ms: 90, type: 'square', gain: 0.06 },
    { f: 2600, ms: 160, type: 'triangle', gain: 0.08, delay: 10 },
  ],
  // M10 No Limits: time drops out (a falling sweep under a high whine), each step a dry tick, a
  // strike a bright cut, time snapping back (a rising sweep), and a burnout (a sputtering buzz).
  overdrive: [
    { f: 900, to: 90, ms: 380, type: 'sawtooth', gain: 0.05 },
    { f: 3200, to: 2400, ms: 420, type: 'sine', gain: 0.03, delay: 40 },
  ],
  step: [{ f: 2200, to: 1600, ms: 24, type: 'square', gain: 0.025 }],
  slash: [
    { f: 3000, to: 700, ms: 110, type: 'sawtooth', gain: 0.06 },
    { f: 220, to: 90, ms: 140, type: 'square', gain: 0.07, delay: 30 },
  ],
  snap: [
    { f: 120, to: 1300, ms: 220, type: 'sawtooth', gain: 0.045 },
    { f: 1568, ms: 160, type: 'triangle', gain: 0.05, delay: 180 },
  ],
  burnout: [
    { f: 160, to: 60, ms: 160, type: 'square', gain: 0.07 },
    { f: 140, to: 70, ms: 160, type: 'square', gain: 0.07, delay: 180 },
    { f: 1800, to: 300, ms: 260, type: 'sawtooth', gain: 0.04, delay: 360 },
  ],
};

export function sfx(key: string): void {
  const a = audio();
  const tones = SOUNDS[key];
  if (!a || !tones) return;
  const now = a.currentTime;
  for (const t of tones) {
    const o = a.createOscillator();
    const g = a.createGain();
    const start = now + (t.delay ?? 0) / 1000;
    const end = start + t.ms / 1000;
    o.type = t.type ?? 'sine';
    o.frequency.setValueAtTime(t.f, start);
    if (t.to) o.frequency.exponentialRampToValueAtTime(t.to, end);
    g.gain.setValueAtTime(t.gain ?? 0.1, start);
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    o.connect(g).connect(a.destination);
    o.start(start);
    o.stop(end + 0.02);
  }
}
