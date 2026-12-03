# CHAOS GAMBIT — working notes for Claude

Chess plus a hand of up to three rule-bending cards dealt by a wheel. Full spec: `Plan.md`
(source of truth). Ambiguities and defaults: `docs/DECISIONS.md` (log every new one there).
Milestone log: `docs/PROGRESS.md`.

## Commands (all cross-platform; Node 22, npm workspaces)

| Command                                | What it does                                                                  |
| -------------------------------------- | ----------------------------------------------------------------------------- |
| `npm ci`                               | install everything (root + `shared`, `server`, `client`)                      |
| `npm run dev`                          | server on :3000 (tsx watch) + Vite client on :5173 (proxies `/ws`, `/health`) |
| `npm test`                             | fast Vitest suite (`shared/test`, `server/test`, `tools`)                     |
| `npm run test:slow`                    | deep perft, 10k differential fuzz, big bot fuzz (`*.slow.test.ts`)            |
| `npm run typecheck`                    | `tsc` for every workspace + tools/e2e                                         |
| `npm run lint`                         | ESLint (flat config, `eslint.config.js`)                                      |
| `npm run build`                        | typecheck shared -> `vite build` client -> `tsup` server (bundles shared)     |
| `npm start`                            | production server: `node server/dist/index.js` (serves `client/dist`)         |
| `npm run e2e`                          | Playwright (Chromium only in this container; see DECISIONS)                   |
| `npm run sim -- --games 5000 --seed 1` | bot simulator -> `reports/balance.md`                                         |
| `npm run gen:card-tests`               | regenerate per-card smoke tests (`-- --skeleton` appends `it.todo` blocks)    |
| `npx tsx tools/pixel-sheet.ts <dir>`   | pixel-art contact sheets (all sprites + card art) for visual review           |
| `npm run gen:icons`                    | regenerate PWA icons + favicon in `client/public/icons` (`tools/icons.test`)  |

A milestone is done only when its acceptance list passes, `npm test` and `npm run build`
are green, screenshots were reviewed (UI work) and it is committed.

## Repo map

```
shared/src/      pure engine + cards + protocol (@cg/shared, TS source, no build step)
  engine/        board movegen rules state actions events ops/ hooks realms mate project rng snapshot
  cards/         defs/<class>.ts catalog classMeta glossary wheel modes
  bot/           search searchpos eval tables brain levels (`@cg/shared/bot`, M9)
  protocol/      messages.ts (zod, v:1)
server/src/      index http ws lobby game session limits (Express + ws, single process)
client/src/      app/ (store, routes) screens/ board/ cards/ (pixel/ = sprite art) fx/ net/ bot/ styles/
tools/           sim/ (bot simulator) gen-card-tests.ts
e2e/             Playwright specs + viewport screenshots
docs/            DECISIONS.md PROGRESS.md
```

## Determinism rules (non-negotiable, §7.1)

- Engine is pure: `apply(state, action) -> { state, events }`. No I/O, no `Date`, no
  `Math.random`, no timers, no iteration order that depends on object/Set insertion order
  (use arrays + stable ids). ESLint + `shared/test/determinism-guard.test.ts` enforce this.
- All randomness goes through `state.rng` (sfc32). The seed comes from `crypto.randomBytes`
  on the server only and never leaves it.
- Ids (pieces, effects, card instances) come from `state.nextId`.
- State is JSON-serializable. A game = `(config, seed, action log)`; `replay()` must
  reproduce it bit-for-bit (tested).
- Functions never live in state: zones/effects/prompts store a `kind` string that is looked
  up in a code registry.

## Engine conventions

- Squares: `sq = rank * w + file`, rank 0 = White's back rank. Main board is 8x8,
  realms may be 4x4/6x6/8x8 (`boards[i].w/h`).
- `piece.color` = owner, `piece.controller` = who moves it (Charm/Possession). "Your/enemy
  piece" in card text means controller. Captured pieces go to the owner's `captured` list.
- Kings are immune to card effects unless the card names the King; ops enforce this.
- Check detection uses movement _geometry_ (type, transforms, Ghost, Slowed, terrain,
  Warrior King, controller pawn direction) but ignores _permissions_ (Frozen, Disarmed,
  Ceasefire...). Kings can never be captured.
- Durations never count the turn in progress ("Frozen 1" = the owner's next turn).
- `PlayerView` (from `projectFor`) is the only thing sent to clients; it is a distinct type.
- Cards are composed from ops in `shared/src/engine/ops`; add a primitive when >=2 cards
  need it. Card UI is generic (`TargetSpec` picker) — never per-card UI.
- Every implemented card needs a generated smoke test (`shared/test/cards/gen/`, run
  `npm run gen:card-tests` after adding cards) and >=2 hand-written tests (core rule + edge
  case) in `shared/test/cards/<class>.test.ts`; `coverage.test.ts` enforces both. Wave-limited
  500-game fuzz: `shared/test/botfuzz-waves.slow.test.ts`.

## Code style

- TypeScript strict, no `any`, `import type` for types, Prettier (110 cols, single quotes).
- No bash-only npm scripts (Ulo is on Windows/iPad too).
- Client: React 18 + Zustand + Framer Motion + CSS Modules with CSS variables. Board is
  DOM/SVG, VFX on a `<canvas>` overlay. Use `100dvh`, safe-area insets, Pointer Events,
  > =44 px hit targets, no hover-only affordances, honor `prefers-reduced-motion`.

## Verifying UI

Screenshots for the viewport matrix (§10.1) via `npm run e2e` (writes `e2e/screenshots/`).
Never mark UI work done from reading code — look at the screenshots.

PWA: `client/public/manifest.webmanifest` + generated icons, deliberately no service worker (see
DECISIONS M8). Codex previews (`/codex/<id>`) are built by `client/src/app/preview.ts` (pure
engine, `tools/preview.test.ts` covers all 252 cards).

Card art is pixel art, never emoji: card defs keep an emoji `icon` as data, the client maps it to
a 16x16 sprite (`client/src/cards/pixel/iconMap.ts`; `tools/pixel.test.ts` requires one for every
card and status/effect kind). The wheel is a ticket wheel shown only to the spinner
(`e2e/wheel.spec.ts`).

Animations: `e2e/fx.spec.ts` (showcase frames in `e2e/screenshots/fx/`, skip/Fast/Off, frame
budget -> `perf.json`) and `e2e/fx-sweep.spec.ts` (all 252 cards animate). They drive the sandbox
through dev-only `window.__cg` (`client/src/app/devtools.ts`). Every card plays its class
template (`client/src/fx/templates.ts`); a Legendary or signature Epic also needs a `bespoke`
key (`shared/src/cards/anim.ts`) and a scene in `client/src/fx/scenes.ts`.

Bot (M9): `shared/src/bot` is a pure alpha-beta engine (PeSTO eval) plus `brain.ts`, which turns
a bot view into one Action (moves, cards, wheel, prompts, Last Chance, draw answers). The client
runs it in a worker (`client/src/bot/`) and only ever posts `projectFor(state, botSide)`; keep it
that way (fairness is tested in `shared/test/bot.test.ts`). Levels and their measured strength:
`shared/src/bot/levels.ts` and DECISIONS M9; `tools/bot-calibrate.ts` replays the measurement
against any UCI engine you supply. `e2e/bot.spec.ts` covers Home -> game vs bot.
