# Progress

3–6 lines per milestone (Plan §0.2).

## M0 — Foundations

- npm workspaces `shared` / `server` / `client`, strict TS (5.9), ESLint 9 flat config with
  determinism rules for `shared/src`, Prettier, Vitest (fast + slow configs).
- `npm run dev`: tsx-watched Express server (:3000, `/health`, `/ws`) + Vite (:5173) proxying
  `/ws` and `/health`. Verified with curl + a ws ping/pong through the proxy.
- `npm run build`: type-check shared → `vite build` → `tsup` (bundles `@cg/shared`).
- `CLAUDE.md`, `docs/DECISIONS.md`, this file.

## M1 — Chess engine (pure, card-ready)

- `shared/src/engine`: card-ready `GameState` (multi-board, owner vs controller, statuses,
  effects registry), sfc32 RNG, FEN in/out, modifier-aware movegen with a transient
  `Position` (make/unmake), geometric check detection, turn state machine (`settle`),
  mate/stalemate (+ Last Chance hook), all draw rules, repetition hashing, `replay()`.
- Perft matches the standard suite (start, Kiwipete, positions 3–6) to depth 4 in `npm test`
  (~4 s) and depth 5 (start, pos 3) in the slow suite.
- Differential fuzz vs chess.js: 200 games in `npm test`, 10 000 games (≈2.7 M positions) in
  `npm run test:slow` (4 parallel files). Legal moves and game endings agree everywhere.
- Perf: legal-move gen ≈ 26 µs (Kiwipete), `apply(MOVE)` ≈ 46 µs — far inside §7.10.

## M2 — Responsive board + local play

- Custom SVG piece sets ("Chaos" + accessible "Minimal"), 5 board themes, tap-tap + drag
  (threshold) Pointer-Events input, keyboard (arrows/Enter/Esc), ARIA grid with per-square
  labels, legal dots/rings, last-move/check highlights, promotion picker.
- Layouts per §10.2 chosen from the viewport (wide rails / phone landscape / tablet / phone
  full-width board), `100dvh`, safe areas, no page scroll; hotseat with optional auto-flip.
- AnimationDirector (event-sourced presentation, skip by tap, self-heal) + synthesized sfx hooks.
- Playwright: 8-viewport matrix (§10.1) plays a real game on each size and asserts board fits,
  squares ≥ 44 px, no document scroll; screenshots reviewed. Found + fixed a director race that
  left the board non-interactive after captures.

## M3 — Lobby, multiplayer, Railway prep

- zod protocol v1 (`shared/src/protocol/messages.ts`), transport-agnostic `Hub` (sessions,
  lobbies, rooms), authoritative `GameRoom` (per-seat projection + redacted events, version
  check, clocks, 120 s disconnect forfeit, rematch with colour swap), `ws.ts` (16 KB cap,
  20 msg/s token bucket, ws ping heartbeat), `/health` with stats.
- Client: socket with resume token, backoff reconnect, reconnect on visibilitychange/online/
  pageshow; Lobby screen (code, share link, host settings, ready/start, public list); online
  game with clocks, presence countdown, rematch votes and a small emote set.
- Tests: 9 hub tests with fake time (forfeit, clocks, GC, host rules) + 9 WebSocket integration
  tests (scripted game, out-of-turn/stale, bad messages, oversized payload, rate limit,
  reconnect, rematch, public list); Playwright two-device (iPad + phone) online game incl.
  reload-resume — passing against `npm run dev` _and_ against the production Docker image.
- Dockerfile + `railway.json` + README deploy steps. **Not deployed:** needs Ulo's Railway
  account (one-click "Deploy from GitHub repo"; see README). Real-device pass pending (§12).

## M4 — Card framework + vertical slice

- Engine: card schema + catalog merged with a 250-card text table generated from Plan.md
  (distributions verified), effect ops, statuses with the born-skip duration rule, effects
  registry, play pipeline (costs, sets, Counter window, Bait & Switch, own-king post-guard with
  re-resolve/fizzle), traps, primed cards, prompts, wheel (wedges, pity, modifiers, Swap/Decline,
  Redraw), realms (borrowed pieces, return map, neutral AI), Last Chance rescue, Fog/reveal
  visibility, `viewToState` for client-side targeting.
- Cards: anchors Counter, Graveyard, Hercules, Ambush (16 edge-case tests) + Buckler, Quick Step,
  Snare, Mud Patch, Shove, Blood for Cards, Wildfire, Time Stop (+ Poison Touch, Execution, Seal
  of Silence early, for Counter-ladder tests). 19 breadth/pipeline/wheel tests.
- UI: procedural cards, hand strip/rail, card sheet with reasons + glossary, generic target
  picker (areas with live preview, multi-step, optional, auto-skip), wheel overlay + Swap/Decline,
  effects chips, zone/trap/status overlays, realm board, phase bars, Codex (250), Sandbox.
- Verified: 500-game card-aware bot fuzz with invariant + redaction checks after every action
  (0 violations); two-device online card game e2e; viewport matrix incl. Sandbox screenshots.

## M5 — Card content in waves

- 5a Effect (58) + Stage (35): every card implemented from generic ops; new shared helpers
  (straight runs, rank shifts, king-step pathing), prompt `freeStep`, `combos` for `squares`.
  Per-card tests: a generated smoke test each (`npm run gen:card-tests`, coverage test keeps it
  fresh) + 179 hand-written core/edge tests; 500-game wave-limited bot fuzz: 0 violations.
  Fixes found on the way: zone self-check, capture-hook ordering (Safety Net collision), Doomed
  clearing, Take Back on kings, Fog leaks (last move, half-visible events), Rewind playability.
- 5b Trap (34) + Counter (22): square/attached/global traps, the full Counter ladder, off-turn
  prompts (Switcheroo, Whistle, Parry, Stolen Fate), `resolveAs` for Mirror Ward/Stolen Fate,
  owner-only mines. 109 hand-written tests; 500-game wave fuzz + 500-game all-card fuzz clean.
  Fixed on the way: Marked vs shields/aura, Poison Dart doom, realm-dead attached traps.
- 5c Attack (37) + Ritual (21): statuses, control, banish, telegraphed Meteor, Snipe (replaces
  the move), Purge, captured-piece revival, Necromancy/Bloodlust/Scapegoat listeners. 72 Attack
  and 39 Ritual hand-written tests; 500-game wave fuzz and all-card fuzz clean.
- 5d Realm (11) + Chaos (32): fair random realm layouts, Underworld revival, Dragon AI + slayer
  reward, rule-worlds, Wild Card/Wild Magic via `resolveAs`, Double or Nothing wrapper, blind
  Deck. 20 Realm + 64 Chaos hand-written tests (seed sweeps for random cards).
- **M5 done:** catalog test green (250 cards, C100/R80/E50/L20, class totals, unique, anim, no
  C/R/E card can target a king); 817 fast tests; 4×500-game wave fuzzes + 500-game all-card fuzz
  with zero invariant/redaction violations; online card e2e plays ~10 random cards per game.

## M6 — Animation pass

- Canvas VFX engine (20 primitives, rAF only while active, particle caps 150 phone / 400 desktop,
  adaptive quality), class × rarity templates for all 8 classes, 34 bespoke scenes (all 20
  Legendaries + 14 signature/set-piece Epics), flying cards (play, set, trap flip, Counter stamp,
  steal swipe), accents for every piece/zone/status event, World Spin turn, realm unfold.
- Wheel: per-wedge flapper ticks + haptics (iOS switch fallback), landing burst, card flip;
  reduced motion = fades everywhere; new Off speed.
- Verified: all 250 cards animate with no errors (e2e sweep); tap-skip, Fast and Off verified;
  heaviest scenes (Big Bang, Wheel of Gods, Dragon's Lair, Meteor, Labyrinth, Orbital Lance) hold
  60 fps on desktop and 59–60 fps at 390×844 with a 4× CPU throttle, never dropping quality.
  Showcase frames reviewed (desktop + phone). Real-device check is on the M8 device list.

### M6 feedback round (Ulo)

- Pixel-art card art replaces emoji everywhere (cards, chips, tokens, banners, VFX glyphs);
  ~240 sprites, 100 % card coverage test, contact-sheet tool; class-tinted card bodies.
- Wheel rebuilt as a diner ticket wheel (20 clipped cards spinning, the front one is the draw);
  the opponent's spin is no longer shown (tinted card back in their hand instead); the drawn
  card reaches the hand only when the wheel lands.
- Opponent's played card shown full size and held to read; their trap/Counter flips face up
  readable; last played card on their panel.
- `e2e/wheel.spec.ts`: my spin vs. theirs, hand timing, the opponent's reveal + last-card
  sheet, wheel frame budget (desktop 54 fps; 390×844 with 4× CPU: 57 fps, worst frame 47 ms).
- Opponent's panel: last card + fanned card backs / face-down tokens (pixel knight, pixel "?") so
  it stays one row on a 390 px phone.
- **M6 done**: full e2e 31/31, `npm test` 826/826, build green, screenshots reviewed.

## M7 — Balance & stability

- `npm run sim -- --games 5000 --seed 1` → `reports/balance.md` (5 000 games in ~90 s on 4
  cores, plus 1 000 card-aware vs no-cards games; byte-identical across worker counts).
  Plan §12 metrics: crashes/invariants, game length, stall/draw rate, card play rate, win-rate Δ
  per card (flag |Δ| > 12 %), Last Chance, wheel rarity vs target; plus a per-class table, a
  95 % interval per card and the cards-help cross-check.
- Bots got a 1-ply chess sense for the balance run (greedy bots drew 97 % of games).
- Found and fixed: positions where every legal move was a zone self-check (block onto your own
  Retreat Tile / onto a portal) left the game stuck; they are now mate (or a Last Chance).
- Tuned: Coronation Rite (+31 % → +12.7 %, now a comeback card), Ethereal Legion (+19.6 % →
  +14.4 %, Ghost 1). Phoenix Rite, Divine Retribution, Mass Promotion and Execution kept with
  documented reasons (`tools/sim/notes.ts`, printed in the report).
- New tests: wheel odds and pity statistics (`shared/test/wheel-odds.test.ts`), Last Chance edge
  cases (stalemate → draw, locked card, a non-fixing card, a hidden Counter cancelling the
  rescue, no moves during it) and the zone-mate regression (`cards-breadth.test.ts`), simulator
  determinism (`tools/sim/sim.test.ts`).
- Final run: 0 crashes, 0 invariant violations, 0 stuck or stalled games; 0 undocumented flags;
  **average game length 84.1 plies** (median 67, p90 166, longest 573); 83 % end in mate,
  draws 16.9 % (mostly bare kings); 27.4 cards played per game, a card in 32 % of turns; Last
  Chance in 19.8 % of games (27 % rescued); wheel within |z| ≈ 1 of its odds; card-aware beats
  no-cards 59.9 % to 40.2 %.
- **M7 done**: acceptance passes in `reports/balance.md`; `npm test` 841/841, `npm run test:slow`
  107/107, e2e card sweep (all 250 cards play and animate), build/typecheck/lint green.
