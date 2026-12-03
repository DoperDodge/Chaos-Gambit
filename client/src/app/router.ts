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

export const useRouter = create<RouterStore>((set) => ({
  route: parseRoute(window.location.pathname),
  go(r, replace = false) {
    const path = routePath(r);
    if (replace) window.history.replaceState(null, '', path);
    else window.history.pushState(null, '', path);
    set({ route: r });
    window.scrollTo(0, 0);
  },
}));

window.addEventListener('popstate', () => {
  useRouter.setState({ route: parseRoute(window.location.pathname) });
});

export const go = (r: Route, replace?: boolean) => useRouter.getState().go(r, replace);
