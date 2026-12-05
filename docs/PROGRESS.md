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

## M8 — Polish & release

- **How to play** (Home → How to play, `/how-to-play`): seven illustrated steps in about a
  minute, swipe / arrow keys / step dots / Back–Next; the last step starts pass & play. First-time
  players get a "New here?" callout on Home until they open it.
- **Codex finish**: every card's sheet has **Preview animation** (`/codex/<id>`): the card is
  played on a demo board with its real animation; Traps are shown springing and Counters
  cancelling a card (all 250 cards covered, `tools/preview.test.ts`). Class badges on cards and
  filters are pixel sprites.
- **PWA**: manifest + generated icons (any, maskable, apple-touch, favicon; `npm run gen:icons`),
  `apple-mobile-web-app-capable`; Add to Home Screen opens full screen. No service worker (see
  DECISIONS).
- **Settings**: every §10 option (animation speed, board theme, piece set, colourblind, haptics,
  sound, coordinates, legal moves, flip, large taps); rows wrap cleanly on phones; colourblind
  mode now reaches card frames and the wheel.
- **Error boundaries**: per-route boundary that recovers on navigation, silent boundaries around
  the VFX/card-FX/wheel/banner layers, animation director and canvas code that can't lock the
  board (`e2e/m8.spec.ts`: a game survives every canvas call throwing).
- **Credits** (version + Railway commit), **README** (local run, Railway deploy from zero,
  troubleshooting, Docker, installing on devices), `/health` reports the live commit.
- **Emulated device pass** (`e2e/devices.spec.ts`, Chromium with touch + mobile emulation): the
  M8 screens on all eight §10.1 viewports; a phone backgrounded mid-game and coming back (dead
  socket that still looks open, as on iOS, and a closed socket); rotation mid-game on phone and
  iPad; long-press and double-tap; an online game with cards on a 360×640 phone.
- Found and fixed by the pass: a returning iPhone could wait up to 60 s on a dead socket (now
  ~3 s); footers (Codex preview, online Emote row) were pushed off 360×640 screens; the phone
  landscape side column squeezed rows together; long-presses could select text mid-game; the
  Settings speed switch broke into a ragged column on phones; on/off switches had 32 px tap areas
  (now 44 px, tested).
- Wheel frame rate: the tickets' soft shadows were the costliest part of a frame; without them the
  wheel runs at 55 fps desktop / 56 fps phone at 4× CPU slowdown in this container (budgets 48 /
  45). Heaviest card scenes: 57+ fps desktop, 47+ phone at 4×.
- Checks at the end of M8: `npm test` 856/856, `npm run e2e` 48/48 (Chromium), lint, typecheck and
  `npm run build` clean.
- Deploy check without Railway access: the production Docker image builds and serves health,
  manifest, icons and deep links; two browsers played online games with cards against it.

### Manual device checklist (for Ulo, on real devices)

Deploy first (README → **Deploy to Railway**), then tick each box on the real device. Chromium
emulation already passed every row marked ✓e (`e2e/devices.spec.ts`, `e2e/online.spec.ts`,
`e2e/cards.spec.ts`, `e2e/m8.spec.ts`); Safari and Firefox need the real thing.

| #   | Check                                                                                                                                                       | Emulated | iPad Safari | iPhone Safari | Desktop Chrome | Desktop Firefox |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------- | ------------- | -------------- | --------------- |
| 1   | Railway URL loads Home; `/health` shows `"ok":true` and the commit you pushed                                                                               | ✓e       | ☐           | ☐             | ☐              | ☐               |
| 2   | Lobby over Railway: create on one device, join on another with the share link, and once by typing the code                                                  | ✓e       | ☐           | ☐             | ☐              | ☐               |
| 3   | A full game with cards: your spin shows the ticket wheel, theirs doesn't; play a targeted card, set a Trap and a Counter; you see the card they play        | ✓e       | ☐           | ☐             | ☐              | ☐               |
| 4   | Background the tab mid-game (app switch / home) for ~30 s while the other side moves; on return the board catches up within ~5 s and your hand is unchanged | ✓e       | ☐           | ☐             | ☐              | ☐               |
| 5   | While one device is away the other shows "Opponent disconnected — N s until forfeit" (after 120 s away the absent player forfeits, by design)               | ✓e       | ☐           | ☐             | ☐              | ☐               |
| 6   | Rotate portrait ↔ landscape mid-game: the board fits, nothing is cut off, the game goes on                                                                 | ✓e       | ☐           | ☐             | –              | –               |
| 7   | Long-press a piece, a card and the title bar: no callout, magnifier or text selection (a long press on a piece selects it)                                  | ✓e       | ☐           | ☐             | –              | –               |
| 8   | Double-tap the board and the panels: nothing zooms; a quick tap-tap moves a piece once                                                                      | ✓e       | ☐           | ☐             | –              | –               |
| 9   | Add to Home Screen: the icon looks right; it opens full screen; the notch and home indicator don't cover anything                                           | –        | ☐           | ☐             | ☐ (install)    | –               |
| 10  | iOS Reduce Motion (or Settings → Animation → Reduced): animations become fades                                                                              | ✓e       | ☐           | ☐             | ☐              | ☐               |
| 11  | Sound on/off in Settings; haptics on a capture (Android only: iOS Safari has no vibration)                                                                  | –        | ☐           | ☐             | ☐              | ☐               |
| 12  | How to play: swipe through the 7 steps; **Play pass & play** starts a game                                                                                  | ✓e       | ☐           | ☐             | ☐              | ☐               |
| 13  | Codex: open a card → **Preview animation** plays; **Play again** replays                                                                                    | ✓e       | ☐           | ☐             | ☐              | ☐               |

Signed off by: \_\_\_\_ (date, devices and iOS / browser versions)

## M9 — Blitz, Chaos slots, discards, last card, Mythics, play vs bot (Ulo's requests)

- **Blitz** (M9a): a card every turn, two slots, 30 s per move (fixed by the mode). Decision
  clocks are a pure plan (`shared/src/engine/clock.ts`) that the server and in-browser games
  share. **Chaos** holds four cards.
- **Discarding set cards** (M9b): a face-down card can be discarded (free) once five of your turns
  have passed since it was set; the opponent only learns that one was discarded.
- **Your last card** (M9c): your own last played card sits on your bar (tap to read it again).
- **Mythic rarity** (M9d): about one pull per player per 15 games (600-game runs: 1.05, 1.16 and
  1.00), a lobby switch to turn it off; prismatic frames, holo foil and a wheel fanfare.
- **Parry Terry and Bounce Back** (M9e): instant Effect cards that summon new pieces with passives
  (parry, bounce, wards), with piece art and bespoke summon scenes. (No Limits joined them in M10.)
- **Play vs bot** (M9f): six levels, Beginner to Grandmaster. `shared/src/bot` (exported as
  `@cg/shared/bot`) is an alpha-beta search (iterative deepening, aspiration windows, PVS,
  transposition table, null move, LMR, futility, killers/history, quiescence) with a PeSTO
  evaluation, on the game's own move generator, so statuses, terrain, realms and the Mythic
  passives are part of what it sees. `brain.ts` turns the bot's view into one action: moves,
  cards (each option played out with the real reducer and searched), wheel, prompts, Last Chance
  and draw answers. It runs in a Web Worker and only ever gets `projectFor(state, botSide)`, so
  it plays fair. Home has a **Play vs bot** panel (level, colour, mode, Mythic switch, remembered
  per device); a "thinking" chip, a 0.7 s minimum pause, Blitz-clock aware.
- **How strong the levels are** (DECISIONS M9, `tools/bot-calibrate.ts`): Grandmaster scored 8/10
  against Stockfish limited to 2500 (about +240), Master 6/7 against 2200 (about +310); Expert
  beat Club 15/16, Club beat Casual 20/20 and Casual beat Beginner 20/20. The labels stay
  conservative: 600 / 1000 / 1400 / 1800 / 2200 / 2500.
- **Tests**: `shared/test/modes.test.ts` (Blitz, Chaos slots, clocks), `discard-set.test.ts`,
  `cards/mythic.test.ts`, `wheel-odds.test.ts` (Mythic odds), `bot.test.ts` (mates, fork,
  stalemate, incremental hash/eval against perft, colour symmetry, card play, draw answers, hidden
  information, wheel, legal decisions in short card games), `bot.slow.test.ts` (bot fuzz in every
  mode incl. Mythic-heavy; level ordering), `e2e/bot.spec.ts` and `e2e/m9.spec.ts`.
- **Balance rerun** (now with the Mythics): `npm run sim -- --games 5000 --seed 1` →
  `reports/balance.md` (last run after the M10 No Limits heat retune): 0 crashes, 0 invariant
  violations, 0 stalled games; average game 84.6 plies, 83.9 % end in mate; every card got played;
  the wheel within |z| ≤ 1.5 of its odds (Mythic 0.91 per player per 15 games, target about 1);
  card-aware bots beat no-cards bots 62.4 % to 37.6 %. Ten cards flagged, all documented in
  `tools/sim/notes.ts`: the three Mythics (high by design, DECISIONS M9) and Grand Mobilization,
  Rite of Resurrection and Field Promotion, which crossed the 12 % line since M7 (their intervals
  reach below it).
- Checks: `npm test` 904/904, `npm run test:slow` 109 passed (5 skipped), `npm run e2e`
  67/67 (incl. `bot.spec.ts` and `m9.spec.ts`), lint, typecheck and `npm run build` clean (run
  at the end of M10, which builds on M9).

## M10 — Reconnect, the back arrow, No Limits (Ulo's requests)

- **Reconnect to match** (M10a): when the connection drops, the game menu ("Connection lost. Your
  seat is held for 2 minutes."), the status line and Home's match card offer **Reconnect to
  match**: the dead socket is dropped, a new one dials at once and the server hands the seat back.
- **The back arrow** (M10b): the browser or phone back arrow, the lobby's back button and Leave
  game no longer resign a running match. The lobby shows a **Return to match** card during play;
  Home lists the match, the lobby you are in, or a paused bot / pass & play game (**Resume**,
  **End game**). Bot and local games pause while you are away; one game at a time (starting
  another asks first); Codex previews and the sandbox borrow the board and give it back.
- **No Limits** (M10c-e), the third Mythic (`EFF-M03`, piece `L`): arrives on the centre of your
  third rank; dashes up to 7 steps forward, back, left or right; strikes only diagonally, only on
  step 1 and step 7 (both in one dash is possible); each turn it dashes adds 1 heat and each turn
  without a dash takes 1 off; a dash at 3 heat burns it out and the opponent controls it for their
  next 2 turns (M10f-g, below). Rules and the reasons behind them: DECISIONS M10. Engine:
  `genDash` / `dashPathOk` (movegen), the `DASH` action, `performDash` (moves), heat and burnout
  (`engine/mythic.ts`), fog-safe events (the path is part of the move).
- **Client**: the dash is built with taps (`board/dash.ts`, `DashBar`: numbered spectrum steps,
  pink strike outlines, Undo step, Cancel, Go, a far tap fills in a route) and sent as one action,
  so the opponent never sees it being built. Both players watch it replayed in **Overdrive**
  (`fx/overdrive.ts`): the board drains of colour behind scanlines, time stops, the piece blinks
  through every step leaving neon afterimages in spectrum order, strikes hit-stop with a blade cut,
  colour snaps back. Burnout plays a red glitch ("Haywire!") and the piece glitches while the
  opponent runs it. New: piece art, pixel sprites (runner card art, heat gauge), a heat badge
  (1-3, red hot at 3), summon scene, five sounds, a Codex demo that strikes twice in one dash.
- **Bot**: searches dashes like any move and never makes the dash that would burn its No Limits
  out unless nothing else is legal.
- **Bot speed with several No Limits** (found by the slow suite after the first M10 commit: the
  Mythic-heavy bot fuzz timed out, Club needed 30-60 s a move with three No Limits a side). The
  capture search no longer chases long-range strike chains (far strikes only in its first two
  plies, strike-and-run dashes searched as quiet, a strikes-only move list), the step-7 strike
  walk prunes paths that can't reach an unstruck piece (same moves, checked against the old
  generator on 3 000 random positions), the fixed-depth levels only bound the root moves their
  noise could never pick, and a 300 000-node cap (in the app also the thinking time, which only
  Master and Grandmaster watched before) falls back to the last finished depth. The
  crowded test board now takes about 1 s at Club and 0.6 s at Expert; `bot.slow.test.ts` went
  from 885 s (one timeout) to 47 s. Details: DECISIONS M10.
- **Heat retune** (M10f-g, Ulo's follow-ups). M10f: a burnout hands No Limits to the opponent for
  their next 2 turns (it was 1), and for a while the 3rd dash in a row burnt it out. M10g: back to
  3 heat, but a turn without a dash only takes 1 heat off instead of resetting it (3, 2, 1, 0), so
  resting one turn buys exactly one more dash. `HEAT_MAX` and `BURNOUT_TURNS` (`engine/mythic.ts`)
  hold the numbers; the card text, dash bar (it now also says a turn without a dash cools it),
  heat badge, log and Haywire banner follow them. Balance rerun: No Limits +22.6 (+21.3 after
  M10f, +19.7 before; all inside its ±8.4 interval), the same ten flagged cards, all documented.
- **Tests**: 9 No Limits rule tests (`shared/test/cards/mythic.test.ts`: reach, no diagonal or
  repeated steps, strikes on steps 1/7 only, double strike, check geometry, Slowed, Parry Terry,
  burnout with 2 turns of haywire, cooling 3, 2, 1, 0, and one rest buying one dash) plus the
  generated smoke test; the Codex demo (`tools/preview.test.ts`); `e2e/nolimits.spec.ts`
  (tap-built dash and replay frames, far-tap route and reduced motion, heat cooling and burnout,
  Codex demo, phone layout) and `e2e/m10.spec.ts` (back arrow, dropped connection, paused
  bot game). Review frames: `e2e/screenshots/nolimits/`. Bot (`shared/test/bot.test.ts`): the
  strikes-only move lists equal the full list filtered, Club and Expert stay under 250 000 nodes
  on the crowded board, the node cap keeps the last finished depth's scores, a level with a clock
  stops in time, and a red-hot No Limits (3 heat) is never dashed again while anything else can
  move.
- Checks: at the first M10 commit `npm test` 899/899 and `e2e/nolimits.spec.ts` 5/5; after the
  bot fix `npm test` 904/904, `npm run test:slow` 109 passed (5 skipped, as before),
  `npm run e2e` 67/67 (`nolimits.spec.ts`, `m10.spec.ts` and the 253-card animation sweep
  included), lint, typecheck and `npm run build` clean. After the retune (M10f): `npm test`
  904/904, `npm run test:slow` 109 passed (5 skipped, as before), `npm run e2e` 67/67
  (red-hot, burnout, haywire and home-again frames reviewed), lint, typecheck and
  `npm run build` clean. After the heat retune (M10g): `npm test` 905/905, `npm run test:slow`
  109 passed (5 skipped, as before), `npm run e2e` 67/67 (cooled, red-hot, burnout, haywire and
  home-again frames reviewed), lint, typecheck and `npm run build` clean.
