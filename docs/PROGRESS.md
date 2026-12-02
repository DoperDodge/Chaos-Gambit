# Progress

3–6 lines per milestone (Plan §0.2).

## M0 — Foundations

- npm workspaces `shared` / `server` / `client`, strict TS (5.9), ESLint 9 flat config with
  determinism rules for `shared/src`, Prettier, Vitest (fast + slow configs).
- `npm run dev`: tsx-watched Express server (:3000, `/health`, `/ws`) + Vite (:5173) proxying
  `/ws` and `/health`. Verified with curl + a ws ping/pong through the proxy.
- `npm run build`: type-check shared → `vite build` → `tsup` (bundles `@cg/shared`).
- `CLAUDE.md`, `docs/DECISIONS.md`, this file.
