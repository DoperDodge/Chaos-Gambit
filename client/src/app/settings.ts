import { create } from 'zustand';
import type { PieceSet } from '../board/PieceSvg';
import { loadJson, saveJson } from './storage';

export type AnimSpeed = 'normal' | 'fast' | 'reduced';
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

/** Effective animation time multiplier (0 = no motion). */
export function speedFactor(): number {
  const s = useSettings.getState().animSpeed;
  const reduced =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (s === 'reduced' || reduced) return 0;
  return s === 'fast' ? 0.5 : 1;
}

export function haptic(pattern: number | number[] = 8): void {
  if (!useSettings.getState().haptics) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported (iOS Safari): ignore */
  }
}
