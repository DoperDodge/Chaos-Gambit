import { create } from 'zustand';
import type { PieceSet } from '../board/PieceSvg';
import { loadJson, saveJson } from './storage';

export type AnimSpeed = 'normal' | 'fast' | 'reduced' | 'off';
export type BoardTheme = 'arcane' | 'classic' | 'walnut' | 'slate' | 'ember';

export interface Settings {
  name: string;
  animSpeed: AnimSpeed;
  boardTheme: BoardTheme;
  pieceSet: PieceSet;
  coordinates: boolean;
  colorblind: boolean;
  haptics: boolean;
  largeTap: boolean;
  autoFlipLocal: boolean;
  sound: boolean;
  showLegal: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  name: '',
  animSpeed: 'normal',
  boardTheme: 'arcane',
  pieceSet: 'chaos',
  coordinates: true,
  colorblind: false,
  haptics: true,
  largeTap: false,
  autoFlipLocal: true,
  sound: true,
  showLegal: true,
};

const KEY = 'cg.settings.v1';

interface SettingsStore extends Settings {
  set<K extends keyof Settings>(key: K, value: Settings[K]): void;
}

export const useSettings = create<SettingsStore>((set, get) => ({
  ...loadJson<Settings>(KEY, DEFAULT_SETTINGS),
  set(key, value) {
    set({ [key]: value } as Partial<SettingsStore>);
    const { set: _s, ...rest } = get();
    saveJson(KEY, rest);
    applyDocumentSettings();
  },
}));

/** Mirror settings that CSS needs onto <html> data attributes. */
export function applyDocumentSettings(): void {
  const s = useSettings.getState();
  const el = document.documentElement;
  el.dataset.speed = s.animSpeed;
  el.dataset.colorblind = String(s.colorblind);
  el.dataset.largeTap = String(s.largeTap);
}

const prefersReduced = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Effective animation time multiplier: Normal 1, Fast 0.5, Reduced 0.6 (fades, no motion),
 * Off 0 (instant). The OS "reduce motion" preference turns Normal/Fast into Reduced.
 */
export function speedFactor(): number {
  const s = useSettings.getState().animSpeed;
  if (s === 'off') return 0;
  if (s === 'reduced' || prefersReduced()) return 0.6;
  return s === 'fast' ? 0.5 : 1;
}

/** Reduced motion (§11): replace movement, particles and shakes with fades. */
export function reducedMotion(): boolean {
  const s = useSettings.getState().animSpeed;
  return s === 'reduced' || (s !== 'off' && prefersReduced());
}

let iosSwitch: HTMLLabelElement | null = null;
/**
 * iOS Safari has no Vibration API, but toggling a native `<input type="checkbox" switch>` (iOS 18+)
 * gives a light system haptic. Older iOS simply ignores the attribute: no tick, no harm.
 */
function iosTick(): void {
  if (!iosSwitch) {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.cssText =
      'position:fixed;left:-200px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    label.appendChild(input);
    document.body.appendChild(label);
    iosSwitch = label;
  }
  iosSwitch.click();
}
const isIOS = () =>
  typeof navigator !== 'undefined' &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

export function haptic(pattern: number | number[] = 8): void {
  if (!useSettings.getState().haptics) return;
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
    else if (isIOS()) iosTick();
  } catch {
    /* unsupported: ignore */
  }
}
