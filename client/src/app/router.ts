import { create } from 'zustand';

/** Tiny pathname router (history API). The server serves index.html for every path. */
export type Route =
  | { name: 'home' }
  | { name: 'local' }
  | { name: 'bot' }
  | { name: 'lobby'; code: string }
  | { name: 'game'; code: string }
  | { name: 'codex' }
  | { name: 'preview'; id: string }
  | { name: 'sandbox' }
  | { name: 'settings' }
  | { name: 'credits' }
  | { name: 'howto' };

export function parseRoute(path: string): Route {
  const parts = path.split('/').filter(Boolean);
  switch (parts[0]) {
    case 'local':
      return { name: 'local' };
    case 'bot':
      return { name: 'bot' };
    case 'lobby':
      return parts[1] ? { name: 'lobby', code: parts[1].toUpperCase() } : { name: 'home' };
    case 'game':
      return parts[1] ? { name: 'game', code: parts[1].toUpperCase() } : { name: 'home' };
    case 'codex':
      return parts[1]
        ? { name: 'preview', id: decodeURIComponent(parts[1]).toUpperCase() }
        : { name: 'codex' };
    case 'sandbox':
      return { name: 'sandbox' };
    case 'settings':
      return { name: 'settings' };
    case 'credits':
      return { name: 'credits' };
    case 'how-to-play':
      return { name: 'howto' };
    default:
      return { name: 'home' };
  }
}

export function routePath(r: Route): string {
  switch (r.name) {
    case 'home':
      return '/';
    case 'lobby':
      return `/lobby/${r.code}`;
    case 'game':
      return `/game/${r.code}`;
    case 'howto':
      return '/how-to-play';
    case 'preview':
      return `/codex/${encodeURIComponent(r.id)}`;
    default:
      return `/${r.name}`;
  }
}

interface RouterStore {
  route: Route;
  go(r: Route, replace?: boolean): void;
}

/**
 * Scroll positions are ours to restore: every history entry gets a key, and coming back to an
 * entry (the back arrow) restores where it was, except Home, which comes back at the top, where
 * the games you can return to are listed.
 */
if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
let keySeq = Date.now() % 1_000_000_000;
const scrollOf = new Map<number, number>();
const keyOf = (state: unknown): number =>
  typeof state === 'object' && state !== null && typeof (state as { k?: unknown }).k === 'number'
    ? (state as { k: number }).k
    : 0;
let current = keyOf(window.history.state);
if (!current) {
  current = ++keySeq;
  window.history.replaceState({ k: current }, '');
}

export const useRouter = create<RouterStore>((set) => ({
  route: parseRoute(window.location.pathname),
  go(r, replace = false) {
    const path = routePath(r);
    scrollOf.set(current, window.scrollY);
    current = ++keySeq;
    if (replace) window.history.replaceState({ k: current }, '', path);
    else window.history.pushState({ k: current }, '', path);
    set({ route: r });
    window.scrollTo(0, 0);
  },
}));

window.addEventListener('popstate', (e) => {
  scrollOf.set(current, window.scrollY);
  current = keyOf(e.state);
  const route = parseRoute(window.location.pathname);
  useRouter.setState({ route });
  const y = route.name === 'home' ? 0 : (scrollOf.get(current) ?? 0);
  // after the screen has rendered (and is tall enough again)
  window.requestAnimationFrame(() => window.scrollTo(0, y));
});

export const go = (r: Route, replace?: boolean) => useRouter.getState().go(r, replace);
