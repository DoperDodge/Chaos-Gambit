# Decisions log

Every default taken where `Plan.md` was ambiguous, and every deliberate deviation, with the
reason. Newest entries at the bottom of each section. Config keys refer to `GameConfig`
(`shared/src/cards/modes.ts`).

## Plan §2 defaults (adopted as written)

| #   | Topic            | Decision                                                                                                             | Config                              |
| --- | ---------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| 1   | Players          | 2 per game; colors random unless host picks                                                                          | `settings.color`                    |
| 2   | Turn             | Own turn N counts only that player's turns (1-indexed); round = both moved                                           | –                                   |
| 3   | Wheel            | Spin at the start of own turn when `ownTurn % 2 === 0`                                                               | `wheelEvery: 2`                     |
| 4   | Slots            | 3 held cards (Bandolier: temporary 4th)                                                                              | `slots: 3`                          |
| 5   | Odds             | C50/R30/E15/L5; 20 wedges (10/6/3/1); pity after 5 non-Epic+ spins doubles Epic+Legendary                            | `wheelWeights`, `pityAfter`         |
| 6   | Full hand        | Wheel still spins, then Swap or Decline                                                                              | –                                   |
| 7   | Duplicates       | Never a card you hold, have set face-down or have primed                                                             | –                                   |
| 8   | Redraw           | Token every 20 own turns (max 1); redraw fills all slots, distinct, excludes discarded                               | `redrawEvery: 20`                   |
| 9   | Cards per turn   | 1 (setting a Trap/Counter counts)                                                                                    | `cardsPerTurn: 1`                   |
| 10  | Order            | Cards first, then one chess move; `consumesMove` cards replace the move                                              | –                                   |
| 11  | Kings            | Immune to card effects unless the text names the King                                                                | –                                   |
| 12  | Counter ladder   | Common→Rare, Rare→Epic, Epic→Legendary, Legendary→anything                                                           | per card `negates`                  |
| 13  | Opponent's wheel | Opponent sees the rarity, never the card                                                                             | `publicRarity: true`                |
| 14  | Classes          | Stage, Trap, Attack, Effect, Counter, Ritual, Realm, Chaos                                                           | `classMeta.ts`                      |
| 15  | Face-down cap    | 2 (Traps + Counters); Counters expire after 10 own turns                                                             | `faceDownMax`, `counterExpiryTurns` |
| 16  | Wins             | Mate, resign, timeout, forfeit after 120 s disconnected                                                              | –                                   |
| 17  | Draws            | Stalemate, agreement, insufficient material, threefold (hash includes effects), 100 plies w/o capture/pawn move/card | `noProgressPlies: 100`              |
| 18  | Timer            | Off by default; 30/60/120 s per move; paused during wheel + Swap/Decline (max 20 s)                                  | `timer`                             |
| 19  | Modes            | normal / chaos (wheel every turn, Legendary weight 8) / pure (no cards)                                              | `modes.ts`                          |
| 20  | Card art         | Procedural frame + class glyph + **pixel-art** picture (was: icon + seeded gradient; changed at Ulo's request, M6)   | `artSeed`                           |
| 21  | Pieces           | Custom SVG set drawn for this project (no third-party art)                                                           | –                                   |
| 22  | Persistence      | None; in-memory on one instance; client handles restarts                                                             | –                                   |

Appendix C questions are parked with the defaults above (own-turn wheel cadence, redraw
fills all slots, one-tier-up Counter ladder, 8 classes, public wheel rarity, Last Chance on).

## Tooling

- **Dependency majors.** Pinned to well-established majors rather than the newest:
  TypeScript 5.9, Vite 6.4, Vitest 3.2, React 18.3, Zustand 5, Framer Motion 11,
  Express 4, tsup 8, ESLint 9. Exceptions for security: `ws` 8.23.1 and `zod` 4.6.7
  (both validate/parse untrusted network input; older versions have DoS advisories).
  `npm audit --omit=dev` is clean. Remaining advisories are dev-only test-runner
  internals (`tinypool`, `@vitest/mocker`) with no fix inside Vitest 3.
- **Vite deduped at the root** (`vite` in root devDependencies) so Vitest and the client
  share one copy; otherwise plugin types mismatch.
- **`@cg/shared` has no build step.** It exports TypeScript source; Vite, Vitest and tsx
  consume it directly and tsup bundles it into the server (`noExternal`). `npm run build`
  type-checks it first.
- **Playwright: Chromium only.** The build container ships Chromium (revision 1243, matching
  `@playwright/test@1.63.0`) and forbids installing other browsers, so WebKit runs are not
  possible here. iOS Safari is approximated with Chromium device emulation (touch, DPR,
  viewport); the real-device pass (§12) covers Safari. Add `webkit` to
  `playwright.config.ts` projects on a machine that has it.
- **Slow suites are split out** (`*.slow.test.ts`, `npm run test:slow`): the 10 000-game
  differential fuzz (~12 min), depth-5 perft and big bot fuzzes. Depth-4 perft on all six
  positions (~4 s) and a 200-game differential fuzz stay in `npm test`. Both suites run
  before each milestone commit.
- **chess.js oracle uses its internal move list.** chess.js 1.4's public `moves()` builds SAN
  and before/after FENs for every move (~2.5 ms/call); the differential fuzz reads the internal
  `_moves()` (from/to/promotion only). chess.js is pinned and dev-only, so this is safe.

## Engine (M1)

- **State shape.** `GameState` follows the §7.2 sketch, with two deliberate changes:
  (a) zones, rule-worlds, hazards and triggers are one `effects[]` list whose `k` (kind) is
  looked up in a code registry — functions can't live in serializable state; (b) the board
  keeps both `cells[sq] = pieceId` and `piece.sq` for O(1) lookups (the invariant checker
  verifies they agree).
- **Owner vs controller.** `piece.color` is the owner (captured list, revival, "own back
  rank"); `piece.ctrl` is who moves it. Card text "your/enemy piece" means controller.
  A Controlled pawn uses its controller's direction; if it reaches its controller's last rank it
  promotes normally (rare; reverts to its owner as the promoted piece when control ends).
- **Check is geometric.** Attack detection uses movement _geometry_ (type, transforms,
  moveAs/addMove, Ghost, Slowed, terrain, zone movement caps, Great Divide, cages, pawn
  direction, Warrior King) but ignores _permissions_ (Frozen, Disarmed, Slime, Ceasefire,
  Eclipse, Iron Curtain, target protections). Kings are immune to card effects, so card
  protections never shield a king and card restrictions never stop a piece from giving check —
  just as a pinned piece still gives check in chess. Kings can never be captured (this also
  covers extra turns: Time Stop can't be used to take a king).
- **Terrain under a king** (fire spreading onto it, etc.) never protects it: the target square's
  own terrain is ignored for attacks; only the path matters.
- **Durations never count the turn in progress.** Every status/effect/set card records
  `born = turn.seq`; ticks at the end of that same turn (and a round boundary right after it)
  are skipped. "Frozen 1" = the piece's next turn; "Shield 2 turns" on your own piece covers
  the enemy's next two turns; a periodic effect ("at the end of each round") first fires after
  the opponent has had a turn to react. "This turn" effects use `tick: 'turn'`.
- **Round boundary** = when play passes from Black back to White (an extra turn for Black does
  not create one).
- **Extra turns count as turns** (own-turn counter, durations, wheel cadence).
- **Draw rules run after mate detection**, so a mating 100th ply still wins. Insufficient
  material is the standard definition (K v K, K+minor v K, bishops on one colour) and counts
  banished pieces; it applies in card modes too (§2 #17).
- **Repetition key** = pieces (+statuses), visible effects (+remaining duration), side to move,
  castling availability, en-passant square; reset by captures, pawn moves and card plays.
- **Castling** is standard (king on e-file, rooks on a/h) with rights derived from `moved`
  flags plus a per-player `noCastle` (Rust, Coup d'État, World Spin, Chess960 Shuffle). Any
  card that displaces a king or rook sets `moved`, so §4.4's "castling rights are cleared by
  effects that move pieces" applies per piece. Castling needs terrain-free squares between king
  and rook; queenside castling crosses the Great Divide and is illegal while it stands.
- **Pawn double steps** are by rank (start rank), so revived/spawned pawns on the 2nd rank may
  double-step; `moved` is still tracked for Cull the Weak / Double Time.
- **Promotion without a choice** defaults to a Queen in the engine; the UI always asks.

## Client (M2)

- **No router library.** A ~60-line pathname router (`client/src/app/router.ts`); the server
  serves `index.html` for every path (history fallback).
- **System fonts only** (no web-font downloads: faster first paint, works offline as a PWA).
- **Pieces:** two sets drawn for this project as inline SVG — "Chaos" (default) and
  "Minimal" (letter tokens; useful for low vision). No third-party art to license.
- **Sound:** synthesized with Web Audio (no audio files to license); `sfx(key)` hooks exist for
  every event, unlocked on first tap for iOS, toggle in Settings.
- **Log notation** is friendly long algebraic ("♘ g1→f3", "e5×d6 e.p.", "O-O") so the client
  never needs SAN disambiguation (it doesn't know the opponent's legal moves online).
- **Pass & play** auto-flips the board to the player to move (Settings toggle) and the game-over
  card names the winner instead of saying Victory/Defeat.
- **Layout breakpoints:** phone landscape = landscape and height < 560 px; wide (3 columns) =
  landscape, width ≥ 900 px and aspect ≥ 1.15; tablet = portrait ≥ 600 px; else phone.
- **Zoom:** the viewport meta allows pinch-zoom (accessibility); double-tap zoom and the iOS
  rubber band are suppressed with `touch-action: manipulation` / `overscroll-behavior: none`.

## Multiplayer & deployment (M3)

- **Dockerfile deviation from the §3 sketch:** npm 10 still resolves devDependency metadata
  when installing without a lockfile, so the runtime stage's `npm install --omit=dev` tried to
  fetch the unpublished `@cg/shared`. The run stage now runs `npm pkg delete devDependencies
scripts` before installing. Verified by building the image and running the two-device
  Playwright game against the container. (This sandbox's egress re-signs TLS, so the local
  verification build added the sandbox CA through a separate build context; that variant is not
  committed and is not needed on Railway.)
- **Not deployed from here.** Deploying needs Ulo's Railway account; the README has the steps.
- **Clocks.** The per-move clock covers a whole turn (card plays don't reset it) and restarts when
  the decision changes (new turn, realm move, prompt). +3.5 s grace when the wheel spun this
  turn. Swap/Decline is capped at 20 s (+3.5 s animation) only when a move timer is set; Last
  Chance gets max(60 s, timer) even with the timer off; card prompts (e.g. Switcheroo) are
  always capped at 30 s because they block the other player. Expiry: move/realm → loss on time;
  wheel → Decline; Last Chance → give up; prompt → default response.
- **Rematch** needs both players' votes and swaps colours.
- **Leaving a lobby mid-game resigns.** A lobby with no connected players is GC'd 15 min later;
  offline sessions not in a lobby after an hour.
- **Emotes** (8 fixed, no free text) are included: the plan lists them as a stretch, they cost
  little and give online play some table talk without moderation concerns.
- **Draw offers** lapse when the recipient completes a turn without answering.
- **Name sanitising:** 1–20 chars, no `<`, `>` or control characters (server-side zod).

## Cards (M4)

- **canPlay returns `true | reason`** (not `false | true`) so a greyed-out card can say why.
- **"Free" cards** (Sidestep, Blink...) don't count toward the per-turn card play (Appendix A).
- **Own-king post-guard (§4.4)** rejects a card that _puts_ its player's king into check
  (deterministic) or re-resolves it up to 25 times then fizzles (random). If the king was already
  in check, a card is allowed — the player still has to escape with their move.
- **Last Chance (§4.3):** an attempt rescues if afterwards the player has ≥1 legal move (a
  `consumesMove` card must leave the king out of check). The search skips the opponent's
  Counters (no hidden info) and realm cards (outcome unknowable); 200 sequences per card, 600
  total. Last Chance lasts until the player gives up (END_LAST_CHANCE) or runs out of options.
- **Primed window:** activation is possible from the turn after priming, for 2 own turns.
- **Traps trigger only on chess moves** (incl. extra moves), never on card displacement (pushes,
  teleports, swaps); card displacement also never triggers zone landing effects. Traps don't
  expire unless the card says so; Counters expire after 10 own turns.
- **Attached traps** are lost if their piece is destroyed rather than captured.
- **Shield** blocks card destruction (instant effects, traps, hazards, fire); it does not block
  occupancy kills, Doomed, Fuse explosions or sacrifices (§8.4).
- **Counter "targets your pieces"** = any piece pick controlled by the counter owner, and every
  Attack card. Bait & Switch is checked on the player's side when an enemy Counter matches.
- **Hidden info in events:** wheel results show only the rarity to the opponent; card gains show
  rarity; discards are private (rarity only) unless an effect reveals them.
- **Realms:** statuses are suspended inside (standard movement); realm moves don't touch the main
  game's ply / no-progress / repetition counters; deaths are recorded with fate `realm`; the
  caster's own-king guard is deferred until the realm closes; a realm whose caster can't move
  ends at once; if the opponent can't move inside, the caster moves again.
- **Hercules** reverting on its far rank promotes to a Queen automatically.
- **Effect icons/names** for chips come from the effect-kind registry; status badges show at most
  three icons per piece (all are listed in the Effects panel).
- **Phones** show effects behind a "✦ N" button (sheet) to keep the full-width board; tablets and
  desktops show chips inline.

## Cards wave 5a — Effect + Stage (M5)

- **Zone self-check.** A move whose _visible_ landing effects (Ice Patch slide, Retreat push,
  Portal jump, Spike Strip, Mutual Destruction) would leave the mover's own king in check is
  illegal, like any self-check. The legal-move filter simulates only public effects (traps,
  interceptors and move listeners are skipped), so hidden cards never leak through legality.
  Environment that _later_ exposes a king (timers, round-end pulls, enemy traps) is allowed — the
  player must answer the check on their next turn, as with any card that gives check.
- **Kings are immune to zones that move pieces** (Portals, Bounce Pad, Ice, Retreat, Conveyor,
  Magnet, Singularity): those cards don't name the King. Terrain (walls, holes, fire, flood,
  cage) still constrains kings. A Bounce Pad step that would expose your king is not offered.
- **Capture hooks run after the capturer lands** (Safety Net, Looter, Soulbound, attached traps),
  so a respawn can never collide with it; a Trojan-style kill now lands, then dies.
- **Doomed** is cleared when the doomed piece captures (§8.4) — it was missing in M4.
- **Take Back** can't move a king (the card doesn't name it); a piece is only returned if its
  previous square is empty and standable.
- **Fog of War:** an event is shown only if _every_ square it names is visible; the last-move
  highlight (turn and per-seat) likewise needs both ends visible.
- **Server-computed block reasons.** `SeatView.blocked` (own seat) carries why each hand/primed
  card is unplayable, computed on the full state; the client prefers it over its own check on
  the reconstructed state (which lacks Time Rewind snapshots and fogged pieces). Hidden enemy
  hands become placeholder instances client-side so count-based checks still work.
- **`squares` targets may list their valid combinations** (`combos`): Great Wall enumerates its
  straight runs, so bots/search find them and the picker narrows highlights after each tap.
- **Interpretations:** Treasure pays the _owner_ of the piece that lands; Graveyard-style
  "placing turn doesn't count" also applies to Permafrost, Magnet, Conveyor, Singularity and the
  Reaper; Magnet/Reaper break distance ties with the seeded RNG; Singularity pulls nearest-first
  (id order on ties) and destroys a piece pulled onto its centre; Rally Ground grants one double
  step per pawn (status `rallied`, no en passant); Reverse Gravity is unplayable if reversed
  enemy pawns would check you; World Spin needs an 8×8 main board; Labyrinth walls are drawn
  from standable squares not adjacent to a king; Mirror Image decoys may go on ranks 2–4.
- **Effect timings:** Buckler/Bulwark/Campfire shields count the piece owner's turns; Quick
  Step, Leapfrog, Hop Skip, Pirouette, Brawler, Sidewinder, Double Time and King's Stride last
  the current turn only; Soulbound's free move is banked for the owner's next turn when the link
  breaks on the enemy's turn; Bandolier's expiry discards the newest non-Keepsake excess card.

## Cards wave 5b — Trap + Counter (M5)

- **Kings never spring traps** (they are immune to card effects); the trap stays hidden. Square
  traps spring when an enemy piece _ends a chess move_ on them, including a capture onto the
  square and even if a landing zone then slides it away.
- **Off-turn choices** (Switcheroo, Whistle, Parry, Stolen Fate) are prompts addressed to the
  card's owner during the opponent's turn; the turn resumes once they answer. Switcheroo never
  offers a swap that would leave the owner's king in check and is mandatory when one exists;
  Whistle and Parry are optional.
- **Trap readings:** Spring Trap returns the intruder but a capture it made stands; Bear Trap's
  extra move is banked for the owner's next turn; Butterfingers locks the card held longest
  (Keepsakes immune); Compulsion forces the intruder only if it has a legal move; Scarecrow
  pushes the pieces nearest their back rank first; Divine Retribution ignores pawn victims and
  king capturers, and a Shielded capturer survives (the capture is still undone).
- **No Man's Land** places its 5 mines as an owner-only hidden zone on standable empty squares of
  the enemy half; the face-down token stays until the mines are spent or 12 turns pass. A
  Shielded piece survives a mine but spends it. Hidden zones never count for move legality.
- **Attached traps** die with their piece in a Realm (realm captures fire no traps); after any
  capture the victim is forgotten (attached cards, piece-bound effects).
- **Counter ladder** exactly as Appendix A; only Counter, Parry, Rope-a-Dope and Greater Counter
  require the card to target your pieces. Mirror Ward re-resolves the attack for its owner with
  random valid targets (12 attempts that don't expose the owner's king, else just cancelled).
  Stolen Fate lets its owner choose targets (no costs paid; Realm, primed and set cards are
  simply cancelled; a card whose effect relied on its cost, like Swap Meet, does nothing).
  Sacrificial Ward discards every non-Keepsake card, revealed. Bluff expires after 5 turns.
- **Marked** pieces are not offered to Buckler/Bulwark and get no Standard Bearer aura. A Doomed
  status earned by the capture itself (Poison Dart) is not cleared by that capture.

## Cards wave 5c — Attack + Ritual (M5)

- **Snipe** lands the slider on the captured piece's square (it stays put if a capture hook
  refilled the square) and is the turn's move. **Assassinate**'s "defended" means another piece
  of the same side attacks the square (geometry; permissions ignored, like check).
- **Gravity Crush** counts chess moves only (being pushed by a card is not moving); a piece
  that never moved qualifies once its side has had 3 turns.
- **Purge** strips every status the enemy's cards put on pieces in the area, good or bad:
  control and transformations revert, Doomed/Fuse simply end, decoys are left alone. Enemy zones
  lose the purged squares (and vanish if none remain); global effects are untouched.
- **Meteor Strike** is a public, telegraphed zone that resolves at the start of the caster's next
  turn; Shield saves a piece. **Orbital Lance** hits your own pieces too, and the own-king guard
  forbids a file that would expose your king. **Coup d'État** may leave the enemy in check.
- **Scramble** picks 4 of the rank's enemy pieces at random when there are more, then applies a
  random permutation (some may stay put). **Shockwave** blasts diagonal neighbours diagonally; a
  piece needs both squares free or it is destroyed (Shield saves it).
- **Hunter's Mark** pays only if the piece is still Marked when you capture it.
- **Rituals** pay their sacrifices as costs before the Counter window (never refunded). Revived
  pieces leave the captured list. Necromancy's risen pieces appear at the start of your next
  turn on a random empty square of your back rank (lost if it is full). Bloodlust triggers on
  captures made on your own turn. Scapegoat negates the capture (the capturer stays, the move is
  spent). Tithe's discard is revealed. Conversion is permanent (the pawn changes colour).
  Kamikaze Pawn and Dark Pact cannot target Shielded pieces.

## Cards wave 5d — Realm + Chaos (M5)

- **Realm layouts** are random but fair: the caster's pieces on its near ranks (pawns on its 2nd
  rank), the others on the far ranks on squares the caster cannot hit with its first move when
  possible (25 attempts). Skirmish falls back to a random enemy non-pawn piece when no piece of
  the same type exists. Pawn Brawl / Cavalry Clash pick up to 3 pawns / 2 knights a side.
- **Underworld Duel** takes up to 3 random captured pieces a side out of the captured lists; the
  fallen go back there (fate `realm`); survivors land on random empty squares of their owner's
  first two ranks (lost if there is no room).
- **Dragon's Lair:** the slayer is the piece whose move took the Dragon; it becomes a permanent
  Queen once back on the main board, and the Epic card follows full-hand rules.
- **Rule-worlds:** Ceasefire is a capture permission (checks still count, cards still destroy);
  the Great Divide binds kings too; Chrono Bubble's second move starts on your next turn.
- **Wild Card / Wild Magic** draw from cards flagged `wild` (instant or persistent, sensible random
  targets). Wild Card announces the card and lets you choose targets; Wild Magic pays costs
  (rituals sacrifice at random) and tries 3 random target sets per card, up to 10 cards.
- **Deck of Many Things** rolls the card when you pick (a blind pick makes this equivalent and
  leaves nothing to peek at). **Double or Nothing** is consumed by the next card that resolves
  (set cards don't); a second resolution that no longer fits does nothing.
- **Card steps never promote** (Lucky Dice, Butterfly Effect stop before the last rank). Lucky
  Pawn's pawn lands on your 2nd/3rd rank, the knight anywhere in your first three.
- **Random outcomes** (rolls, wheel segments) are announced to both players. Random effects that
  would expose your own king re-roll (25 tries) and then fizzle; Big Bang and Pandemonium reroll
  arrangements that leave either king in check. Wheel of Gods' Echo chains at most 3 extra spins.
- Round-based hazards (Tornado, Sinkhole Storm, Starfall, Pandemonium, Poltergeist) don't act in
  the round they are cast.

## Animation pass (M6)

- **Layers.** One `<canvas>` overlays the board on screen (main board or realm) and draws in board
  space; effects addressed to another board are skipped. Flying cards are a DOM layer above it.
  The announcement banner sits at the top edge (over the header) so neither the card, which
  lands on the board's centre, nor the board effect is hidden under it.
- **Card play sequence.** The card flies in from its player's side (Common slides, Rare flips,
  Epic/Legendary slam), holds, then shrinks into its first target. The class × rarity template
  starts at 30–40 % of the card beat and the bespoke scene plays on top. Card beats stay
  650/950/1500/2600 ms (inside §11's budgets); state changes play in the following beats, so the
  effect lands as the board changes. Traps/counters (set) shrink into their square or token.
- **No missing animations by construction.** Templates are `Record<CardClass, …>` and scenes
  `Record<BespokeKey, Scene>` (a card naming a scene that doesn't exist fails to compile); the
  catalog test requires a bespoke key for every Legendary and signature Epic, and
  `e2e/fx-sweep.spec.ts` plays all 250 cards and requires each to draw something, error-free.
- **Scenes look ahead** at the rest of the event batch (walls about to rise, pieces about to
  spawn, mines about to be laid) rather than the engine emitting presentation-only events.
- **World Spin:** the engine turns every piece 90° clockwise; the board element starts a
  quarter-turn back and spins into place while the pieces tumble. **Realms** unfold up out of the
  table (2D scale anchored on the near edge) and the main board drops back on return. A 3D
  perspective fold was tried and dropped: 30 fps on a desktop-size board under software
  compositing.
- **Camera** (shake ≤ 6 px, push, spin, fold) is a transform on the board element, with
  `will-change: transform` set only while it moves (unpromoted, every frame repainted the whole
  board: 30 fps in Dragon's Lair).
- **Adaptive quality** (§11): under 40 fps for 1 s → half the particles and no shake, for the rest
  of the page session (no flip-flopping between tiers).
- **Speeds:** Normal 1, Fast 0.5, Reduced 0.6 as fades (no travel, particles, shake or camera; the
  wheel doesn't spin), plus an added **Off** (0: no animations, no wheel overlay; a full hand
  still gets the Swap/Decline dialog). The OS reduce-motion preference turns Normal/Fast into
  Reduced. e2e runs with Off.
- **Wheel:** (superseded by the ticket wheel below) the spin is driven per frame so each wedge
  passing the pointer flicks the flapper and ticks a haptic and a click (at most every 45 ms).
  iOS has no Vibration API: `haptic()` toggles a hidden native switch (`<input type="checkbox"
switch>`, iOS 18+), which gives a light system tick and is ignored elsewhere.
- **Performance evidence:** no iPad or phone in this container, so Chromium numbers stand in: the
  heaviest scenes at a 390×844 viewport with the CPU throttled 4×, plus desktop
  (`e2e/fx.spec.ts` writes `e2e/screenshots/fx/perf.json`). Real-device numbers go in the M8
  device pass.
- **Dev hooks:** `window.__cg` (sandbox reset/play/skip, VFX counters) is installed only under
  `vite dev` (dynamic import behind `import.meta.env.DEV`; absent from the production bundle).
- The log names a card's targets from the position before the play ("Shove on rook a8"); the
  realm name moved from a floating title (it collided with the header on short screens) into
  the status line.

## M6 feedback round (Ulo: pixel art, ticket wheel, opponent's cards)

- **Pixel art instead of emoji** (Ulo: "no emojis for the card art, pixel art instead").
  Overrides the emoji picture of §2 #20. 16×16 hand-made and procedurally drawn sprites
  (`client/src/cards/pixel/sprites/`, ~240 of them) on a 32-colour palette, auto-shaded and
  outlined, composed onto a 40×24 class backdrop (seeded by card id, rarity glow/sparkles) and
  scaled up nearest-neighbour to cached data URLs. Card defs keep their emoji `icon` as data
  (tests, logs, the catalog); the client maps icon/card id → sprite (`iconMap.ts`), and
  `tools/pixel.test.ts` requires a sprite for all 250 cards and every status/effect kind.
  `npx tsx tools/pixel-sheet.ts <dir>` writes contact sheets for review. Every card, status chip,
  token, banner and VFX glyph uses the sprites; card bodies are tinted by class (the seeded hue
  read as noise next to the art).
- **Ticket wheel** (Ulo: "like the receipt wheels at old restaurants … the one on top when it
  stops is the card you draw"). A diner order wheel: a metal ring with 20 clipped cards (the 20
  wedges, 10/6/3/1, so the picture still equals the odds, §2 #5), seen slightly from above. It
  spins ~2.5 s (quartic ease-out, ratchet overshoot and clack back), the cards trail while it is
  fast and swing on their clips when it stops, a flapper under the front card ticks (haptic +
  click) per card, and the front card is the server's wedge: it unclips and comes forward large
  with its full name and rarity. Decoys are cosmetic and client-random (they never reveal
  anything); a session pool of decoys is drawn in idle time so a spin does not stall on its
  first frame. Card special wheels (Fortune Cookie, Altar of Fate, Deck…) show tickets in their
  own odds. Rerolls, Redraw's draws and all but the last of several spins in one batch are quick
  (~1 s spin). Reduced motion: no spin, the result fades in. A tap skips.
- **The hand follows the animation**, not the server: a won card reaches the hand when the
  wheel finishes (it used to appear while the wheel was still turning) and a played or set card
  leaves the hand when its beat starts.
- **The opponent's spin is not shown** (Ulo). Overrides §4's "opponent sees a small wheel
  (~1.5 s)". The public rarity (§2 #13) is still shown: a card back tinted with that rarity pops
  into their hand and glows for a few seconds.
- **The opponent's played card is shown, readable** (Ulo): it comes up as the full card (all its
  text) in the middle of the screen and holds 1.9–2.2 s (fly-in included, scaled by the speed
  setting; a tap skips) before shrinking into its target as the board effect starts. My own
  cards keep the short flight. Face-down sets stay card backs (§2 hidden info); when the
  opponent's trap springs or Counter fires, it flips face up (a real card back turning over)
  and holds +1.3 s. Their last played/revealed card stays on their panel: tap to read it again.
  A card stopped by a Counter no longer plays its board effect before the "Cancelled" stamp.

## Balance & stability (M7)

- **Simulator.** `npm run sim -- --games 5000 --seed 1` (`tools/sim/run.ts`) forks one worker
  process per CPU (worker threads don't inherit tsx's loader); every game is seeded from
  (seed, game index) only, and the wheel expectations are kept as integer counts, so the report
  is byte-identical whatever the worker count (`tools/sim/sim.test.ts`). `--cross N` adds
  card-aware vs no-cards games (default 1 000), `--json` dumps the raw stats.
- **Smarter bots for the balance run.** With the plan's greedy-capture moves, 97 % of bot games
  were draws (90 % bare kings), so every card's Δ read 0. The sim's bots (`smart`) keep the
  plan's card policy (a random playable card with random targets) but move with a 1-ply sense:
  mate in one, the capture's value, the moved piece's safety before vs. after, a small check and
  pawn-push bonus, no stalemating when ahead. 83 % of games now end in mate. The fuzz tests keep
  the old `cards` style. `chess` = the same moves, no cards (the cross-check).
- **Δ** = score (win 1, draw ½, loss 0) of side-games where the card was played minus the score
  of side-games where it wasn't; flagged at |Δ| > 12 % with n ≥ 30 (§12). The report also shows
  a 95 % interval and Δ against "held but never played". Every flag needs a note in
  `tools/sim/notes.ts`; the report prints it and fails the acceptance line without one.
- **Mate through a zone (engine fix).** The sim found games where the side to move had chess
  moves but every one was removed by the zone self-check filter (a block onto your own Retreat
  Tile bounces back; a block onto a portal square teleports away), so nobody could act. Mate /
  stalemate detection and the Last Chance rescue search now use the same filtered legality
  (`hasMainMove`): those positions are mate (or a Last Chance). Compulsion / Provoke still only
  bind when satisfiable, so they never empty the list.
- **Coronation Rite (RIT-E05) tuned.** Plan: "Sacrifice two pawns: a third pawn of yours becomes
  a Queen permanently" won 80 % of the games it was played in (Δ +31, interval +26..+36). Three
  pawns: +30; two pawns + a knight or bishop: +24. Now: "If you have no queen: sacrifice two
  pawns and a knight or bishop, and a third pawn of yours becomes a Queen permanently" (+12.7,
  interval +4.6..+20.8). It becomes a comeback card, like Phoenix Rite, which fits §1's
  "comeback plays". Card text lives in Plan.md's appendix (generated `text.ts`); balance changes
  override it in the card def (`text:`), so the plan stays as written and the changes are here.
- **Ethereal Legion (EFF-E04) tuned.** "All your pieces are Ghost for 2 turns" = this move plus
  two more of mass X-ray captures and checks through pieces: Δ +19.6 (interval +15..+24). Now
  Ghost 1 (this move and your next): +14.4 (interval +9.9..+18.9).
- **Kept with documented reasons** (all intervals reach below 12 %): Phoenix Rite, Divine
  Retribution (Legendary), Mass Promotion and Execution (small samples, selection). The bots
  pick random targets, so most cards read near 0 (Commons +0.2 % on average, Epics +3 %,
  Legendaries +3.4 %); the flags are cards that gain material whatever the targets.
- **Stall / draw loops.** No game reached the 2 000-action cap; the longest was 573 plies. The
  100-ply no-progress rule (reset by a card play, §2 #17) plus threefold repetition end every
  bot game, so no extra turn limit was added. Loop guards that exist: `settle()` throws on a
  runaway turn loop (64 passes), the sim reports stuck games (nobody can act) and stalled games
  (cap) as failures.
- **Average game length** (documented, §13 M7): 84.1 plies (median 67, p90 166), 27 cards played
  per game, a card in 32 % of turns. White scores 52.6 % (44.1 % wins, 16.9 % draws). Last Chance
  in 19.8 % of games, rescued 27 % of the time. Card-aware beats no-cards 59.9 % to 40.2 %.
- **Wheel odds validated**: observed vs expected (given each spin's pity state) within |z| ≈ 1
  for every rarity over 245 858 spins; pity spins land Epic+ 32.7 % (target 33.3 %). Pity is
  active on 18.6 % of spins vs. a 22.6 % long-run share because every game starts its counters
  at 0. `shared/test/wheel-odds.test.ts` checks the odds with and without pity, the counter
  rules and the long-run shares statistically.

## Polish & release (M8)

- **How to play is offered, not forced.** Seven illustrated steps (chess, the wheel, the hand,
  card-then-move, face-down cards, kings + Last Chance, the eight classes) that read in about a
  minute. A first-time player sees a "New here?" callout on Home until they open it once
  (`cg.howto.seen` in localStorage); it never blocks the screen, so a friend arriving through a
  share link goes straight to the lobby. Swipe, arrow keys, step tabs or Back/Next; the last step
  starts a pass-and-play game. The pictures are real board squares in the player's board theme
  and piece set, plus real cards, so they match what the game shows.
- **Codex previews run in the browser.** `/codex/<id>` (e.g. `/codex/TRP-C01`) plays the card on a
  demo board, seen by its owner, through the normal Game screen and animation director; the board
  stays playable afterwards and **Play again** replays. The script is built on the fly by the pure
  engine (`client/src/app/preview.ts`): the card goes to the side to move in the first of five
  fixed positions where it has a legal play (the same list the e2e card sweep uses) and is played
  on its first target sequence. A face-down card is shown doing its job: a small search (budget
  400 engine calls, a few ms) finds a quiet move and an enemy reply that springs a Trap, or an
  enemy card that a Counter cancels (a matching bait card is put in the enemy's hand). All 250
  cards get a preview; every Trap springs except No Man's Land (it only lays mines) and every
  negating Counter cancels a card (`tools/preview.test.ts`). Fixed seeds make previews identical
  on every device.
- **PWA without a service worker.** `manifest.webmanifest` + icons (192/512, maskable 192/512,
  apple-touch-icon 180, favicon 32) make Add to Home Screen open full-screen. No service worker:
  the game needs the server anyway, and a cached bundle would outlive Railway redeploys and talk to
  a newer server. `index.html` is served `no-cache`, hashed assets are immutable, so a launch always
  gets the live version.
- **Icons are generated, not drawn by hand.** `npm run gen:icons` (`tools/gen-icons.ts`) draws a
  fan of three card backs (Rare, Epic, Legendary frames) with the pixel knight, on the app's
  purple background; maskable icons keep the art inside the 80 % safe circle. `tools/icons.test.ts`
  checks sizes, the manifest, the safe zone and that the committed PNGs match the generator.
- **Class badges are pixel sprites.** The class glyph on cards, the Codex filters and How to play
  use one pixel sprite per class (rock, spikes, swords, sparkle, shield, candle, portal, dice), in
  line with Ulo's no-emoji direction; emoji also render differently on iOS, Android and Windows.
- **Errors stay local.** The app-level error boundary is keyed by route, so navigating away from a
  crashed screen recovers it. Decorative layers (VFX canvas, played-card FX, wheel overlay,
  banners) sit in their own boundaries that render nothing on error, so a presentation bug never
  takes the board down. The animation director catches errors in a beat's builder, start and end
  and moves on (the `busy` flag always clears, so input never locks), and a failing 2D canvas
  (`getContext` throwing or returning null) disables VFX and card art drawing instead of throwing.
  `e2e/m8.spec.ts` plays a heavy card and moves with every canvas call throwing.
- **Statuses are in the board's accessible names** ("e4, white pawn, frozen"), so screen readers
  and tests see Frozen, Shielded, Ghost and the rest.
- **Colourblind mode reaches card frames.** Rarity colours are CSS variables (`--r-common` ...),
  which colourblind mode overrides, instead of hard-coded hex in card frames and the wheel.
- **Which build is live.** `/health` reports `commit` (Railway's `RAILWAY_GIT_COMMIT_SHA`, short)
  and Credits shows `v<version> · <commit>`; the Dockerfile declares the variable as a build arg.
- **Deploy check without Railway access.** The README's Docker steps were run here: the image
  builds and serves `/health`, the manifest, icons and deep links, and two browsers completed an
  online game with cards against it (`E2E_BASE_URL` points Playwright at the container; ran
  `e2e/online.spec.ts`, `e2e/cards.spec.ts` and the M8 how-to/PWA tests). Inside this container's
  sandbox the build needed its HTTPS proxy CA added to a scratch copy of the Dockerfile; Railway
  needs nothing like that.
- **Device pass.** Emulated here with Playwright (Chromium: phone, tablet and desktop viewports,
  touch, rotation, reload/reconnect). Safari/WebKit isn't installed in this container, so the real
  iPad/iPhone pass is a manual checklist for Ulo in `docs/PROGRESS.md`.
- **Coming back to a backgrounded tab reconnects in ~3 s.** iOS freezes a background tab and its
  socket dies, but the page can still see it as open, and the 60 s dead-socket check made a
  returning player wait up to a minute. On `visibilitychange`/`pageshow`/`online` the client now
  pings an open-looking socket and, if nothing at all arrives within 3 s, drops it without
  waiting for a close handshake and connects again; the server hands the session to the new
  connection (it already did). `e2e/devices.spec.ts` routes the phone's socket through
  Playwright to model both cases: a dead socket that looks open (back in ~3.5 s) and a closed one
  with refused reconnects (back in under a second once visible).
- **A screen's footer gets room under the board.** `computeLayout` reserves the measured height of
  the Game screen's `footer` in the phone and tablet layouts (floors: 300 px phone, 360 px tablet
  board), so footers are never pushed below the screen. The Codex preview footer is one short row
  on phones (the title bar already names the card) and stacks its buttons in the wide layout's
  narrow rail. The phone-landscape side column now scrolls instead of squeezing its rows into
  each other.
- **Emotes live in your own player bar.** The online Emote row cost a whole row under the hand,
  which a 360×640 phone doesn't have (it was clipped). The toggle is now an icon in your bar and
  the picker floats above the bottom of the screen (tap outside to close), so online games keep
  44 px squares on that phone.
- **No text selection in a game.** The game screen sets `user-select: none` (fields excepted, iOS
  won't type into them otherwise) so a long press on a name or the turn line never starts an iOS
  selection with handles. Long-pressing a piece works as a tap; the board already prevents the
  context menu, and the body disables double-tap zoom (`touch-action: manipulation`).
- **Settings rows wrap as a unit.** A control that doesn't fit beside its label moves below it in
  one piece (right-aligned) instead of breaking the four-way Animation speed switch into a ragged
  column; segments are 40 px tall. How to play's step dots are 44 px targets, and so are the
  on/off switches (the track stays 32 px; a `::before` pads the tap area).
- **Wheel tickets have no soft shadows.** They keep the rarity ring, but not the cards' blurred
  drop shadow and inner shadows: Chromium redraws the tickets as the ring turns, and those
  shadows were the costliest part of a frame (7–11 fps on a slow run, measured by switching parts
  of the scene off). The class badge's ring is a border rather than an inset shadow everywhere.
- **Frame budgets on a shared machine.** This container's speed drifts (the same build measured 42
  and 53 fps a few minutes apart; M7 and M8 run interleaved measured 43.7 and 43.5), so the wheel
  frame-budget test takes the best of three tries per viewport. A real regression is slow on every
  try; one slow try is a neighbour's load. The thresholds (48 desktop, 45 phone at 4× CPU) stay.
- **e2e: random games can end early.** The online-with-cards test stops at the Game over dialog
  (a random game reached threefold repetition at ply 24 once) instead of failing on a covered hand.

## Ulo's M9 requests (Blitz, Chaos slots, discards, last card, Mythic, bots)

- **Blitz is a mode, not a lobby option.** "A card every round, only 2 card slots, 30 seconds for
  every move": the wheel spins at the start of every one of your turns (`wheelEvery: 1`), you hold
  two cards, and the move timer is fixed at 30 s (`ModeInfo.fixed`, so lobby options can't change
  it). A full hand when the wheel lands offers Swap/Decline as usual (20 s, then it declines). The
  wheel's animation doesn't eat into the move (a 3.5 s grace on turns the wheel spins), prompts
  get 30 s and Last Chance at least 60 s. Running out of time on a move loses the game, as in
  timed games before (§2 #18). Normal-mode Legendary odds; Chaos keeps its boosted ones.
- **One clock plan for every kind of game.** `clockPlan` (`shared/src/engine/clock.ts`) says whose
  clock runs, for which decision, for how long, and what running out does; the server arms its
  timers from it and pass-and-play / bot games run the same plan in the browser
  (`client/src/app/localClock.ts`), so Blitz plays the same offline. It is pure (no timers in
  `shared/`); the same decision keeps a running clock, a new one starts fresh.
- **Chaos holds four cards.** "Add a 4th slot for the actual chaos mode": Chaos now has four hand
  slots (Normal three, Blitz two). The face-down limit stays two in every mode.
- **Discarding a set card.** A face-down card you set can be taken off the table once five of your
  turns have passed since you set it ("button appears after 5 turns"): a **Discard** button under
  it (two taps: Discard, then Sure?). It is free (no card play, no move), it goes to your discard
  pile, and it frees a face-down slot for another Trap or Counter. The opponent only learns that
  a face-down card was discarded, never which one, and never sees the countdown
  (`PlayerView.faceDown[i].discardIn` is only in the owner's view). Primed cards (already
  revealed) can't be discarded this way.
- **Your last played card is on your bar.** The opponent's last card already sat on their bar
  (M6 feedback); yours now sits on your own bar, tagged "yours", and opens the card sheet on tap.
  In pass and play each bar shows its own player's last card.
- **Mythic is a fifth rarity.** "Only pull these every 15 games level of rare": a player pulls a
  Mythic about once per 15 games. The weights are tuned with the simulator's spins per game
  (`MYTHIC_WEIGHT`, Normal 0.26, Chaos 0.15, Blitz 0.15 against ~100 for the other rarities;
  600-game runs gave 1.05, 1.16 and 1.00 per player per 15 games). Bot games run about 80
  plies, which is close to a typical human game; much shorter games make Mythics rarer than
  that, longer ones more common. Mythics only come off the regular wheel (never Gambler's Wheel,
  Jackpot or other card-driven spins), pity doesn't raise them, and pulling one resets pity like
  an Epic. Mythic cards can't be Countered.
- **Mythics can be switched off.** The lobby's "Mythic cards" switch (on by default, host only,
  card modes only) sets `disableMythic`, and the wheel then never lands on Mythic. "Exotics" in
  the request read as the Mythics.
- **A Mythic looks and sounds like nothing else.** Prismatic frame that slowly turns, a holo foil
  sweep, a starfield backdrop behind the art, its own colour (`--r-mythic`, teal in colourblind
  mode), a `✺ MYTHIC ✺` wheel title with its own fanfare and burst, a longer card beat (3.2 s)
  with a prism vignette, and bespoke summon scenes. The summoned pieces have their own shapes
  (a fencer and a spring-ball) with a gem, glow on the board and show "ready"/"recharging"
  badges. Reduced motion turns the turning, glow and sweep off.
- **Parry Terry and Bounce Back are summons.** Both Mythics are instant Effect cards that put a
  new piece of yours on the centre of your third rank: you choose d3 or e3 (d6/e6 for Black); if
  both are taken you choose among the nearest empty squares (same rank first). They count as
  pieces for every rule (can be captured, Charmed, moved by cards when their passive allows it).
  Terry ('T') moves like a queen limited to two squares; Bounce Back ('U') moves one square
  forward, left or right, never back or diagonally, and never captures backwards either.
- **"Every 2 turns" means every other enemy turn.** Each passive is up on every other turn of
  the enemy, starting with the first enemy turn after the piece arrives (so a fresh Terry is
  never a free target). The phase flips at the end of every enemy turn, so extra turns,
  revivals and changes of controller keep the rhythm. The UI badge says "ready" when the passive
  will be up on the enemy's next turn.
- **Terry's parry.** While it is up, the first enemy attack on Terry that turn is parried and the
  parry is spent: an enemy piece that captures him is destroyed instead and Terry stays (a
  Shielded or Warded capturer is only stopped); an enemy king can't capture him at all that turn
  (kings can never be captured, so the move is simply illegal); an enemy Attack card or Stage
  effect does nothing to him — the whole effect, so a multi-hit card can't hit him twice. Traps,
  Effects and Chaos cards are not "attacks" and aren't parried. A ready Terry can still be
  targeted (the parry is the point); check detection ignores the parry (geometry only).
- **Bounce Back's wards.** While Bounce Back is on the board, his controller's two most valuable
  pieces besides him and the king are **Warded** (ties: the older piece): no enemy piece can
  capture them and no enemy card affects them (they can't be targeted and area effects skip
  them). Wards are recomputed whenever the game settles, so they move with promotions, captures
  and new pieces; they are never moved halfway through a card. "Bounce back can only be affected
  by any form of attack every other turn": on the turns his passive is up nothing of the enemy's
  can capture or affect him, and on the other turns he is an ordinary piece. Board-wide effects
  that move every piece (World Spin) still move him; Realms don't know about passives.
- **Your own cards always work on your Mythic pieces.** Passives only stop the enemy's pieces and
  cards; a ward doesn't stop the owner's Swap or Transform. A Terry or Bounce Back turned into
  something else permanently loses the passive.
- **Mythic win rates are high by design.** The balance report flags them: the side that plays one
  scores about 70 % in bot games (5 000-game run after the M10 No Limits heat retune: Parry Terry
  +24.2, Bounce Back +21.6 and No Limits +22.6 points over the games where it wasn't played, about
  130 plays each).
  They're one pull in 15 games, so they are meant to swing the game the way the request describes;
  the lobby switch turns them off.
- **The bot runs on the player's device.** "A bot mode with selectable levels of difficulty":
  bot games are local sessions like pass-and-play (`SessionKind 'bot'`), with the bot thinking in
  a Web Worker (`client/src/bot/`) so the board never stalls. No server work, no network, and it
  plays offline from the installed app. The engine lives in `shared/src/bot` (pure, no clock of
  its own: the worker passes `performance.now` in) and is exported as `@cg/shared/bot`, so the
  app's main bundle only carries the level list.
- **The bot plays fair: it sees exactly what a human opponent sees.** The worker gets only
  `projectFor(state, botSide)` (the same `PlayerView` the server sends a player), rebuilt with
  `viewToState` + `prepareView`: the opponent's hand and face-down cards are blanks, and its RNG
  is its own (seeded from the browser's crypto, never the game seed), so it can't foresee the
  wheel or a random card. A card choice that only fails because of something hidden is refused
  by the real game; the bot then decides again without cards (and as a last resort plays a legal
  move). Tested in `shared/test/bot.test.ts` (same view in, same decision out).
- **How it plays chess.** Alpha-beta with iterative deepening, aspiration windows, principal
  variation search, a transposition table, null-move pruning, late-move reductions, futility /
  reverse-futility / late-move pruning, killer and history ordering and a quiescence search. The
  evaluation is PeSTO's tapered piece-square tables (Ronald Friederich, published on the Chess
  Programming Wiki) plus pawn structure, mobility, bishop pair, king shelter and drawish-ending
  scaling. Moves come from the game's own move generator, so statuses, terrain, realms and the
  Mythic passives (parry, wards) are part of the search; card modifiers are folded into the hash
  so cached results never mix up two positions that look the same but move differently.
- **How it plays cards.** Every playable card and target choice (sampled when there are many) is
  played out with the real reducer on the bot's view and the result searched for a node budget,
  against the same search without a card. A card is played when the gain beats what keeping it is
  worth (its rarity; never hoard a Mythic) plus what a Trap, Counter or Ritual will do later that
  the search can't see yet. The wheel: reroll a Common when allowed, take into a free slot, swap
  out the least valuable card for a better one, else decline. Prompts and Last Chance try every
  answer the same way. Old set cards are discarded when the table is full and another waits.
- **Six levels, Beginner to Grandmaster.** Beginner (searches 1 ply, heavy noise, a quarter of its
  moves random, cards at random), Casual (2 ply), Club (3), Expert (4) with shrinking noise and
  card budgets, then Master (1.2 s per move) and Grandmaster (3.2 s, full strength, no noise).
  Under a clock (Blitz) it never uses more than the time left minus 2.5 s. Level, colour (White,
  Black, Random), mode and the Mythic switch are remembered on the device (`cg.offline`).
- **How strong the levels are (measured).** Plain chess (Pure mode), balanced openings from a
  fixed list, colours alternating; the reference is Stockfish 19 (the npm WASM build, run only in
  a scratch folder, never shipped) with `UCI_LimitStrength` and `go movetime 2000`. A game is
  adjudicated when Stockfish sees ±10 pawns four of its moves running, or a dead draw (within
  0.15 pawns for 12 moves) after move 70.

  | Match                                     | Games | Score   | Performance        |
  | ----------------------------------------- | ----- | ------- | ------------------ |
  | Grandmaster vs Stockfish `UCI_Elo` 2500   | 10    | 8 / 10  | about +240 → ~2700 |
  | Master vs Stockfish `UCI_Elo` 2200        | 7     | 6 / 7   | about +310 → ~2500 |
  | Expert vs Club (bot vs bot, depth 4 vs 3) | 16    | 15 / 16 | at least +400      |
  | Club vs Casual (depth 3 vs 2)             | 20    | 20 / 20 | at least +400      |
  | Casual vs Beginner (depth 2 vs 1 + noise) | 20    | 20 / 20 | at least +400      |

  The samples are small (the strong levels take 2-9 minutes a game here) and `UCI_Elo` is only
  roughly a human rating, so the labels stay conservative: Beginner ~600, Casual ~1000, Club
  ~1400, Expert ~1800, Master ~2200, Grandmaster ~2500. Each level beats the one below it
  almost every game, so a player moving up always meets a clearly stronger opponent.
  `tools/bot-calibrate.ts` reruns the measurement against any UCI engine. (Measured before the
  M10 search speed-ups, which leave the moves each level can pick, and their odds, unchanged.)

- **It answers draw offers, never makes them.** It accepts when its search says it is clearly
  worse (1.5 pawns or more; the two weakest levels are less discerning), otherwise a "Draw
  declined" banner says it plays on. A bot that offers draws would only nag.
- **It moves at a human pace.** An answer is never shown sooner than 0.7 s after the bot's turn
  starts, a "thinking" chip sits in its player bar, and without a clock it stops thinking after
  12 s. In the log the human seat is "You" ("You offer a draw", "Your Trap sprang").
- **A piece's last move and starting square are public.** `PieceView` now carries `lastMoved`
  and `origin` (everyone sees both on the board anyway). The bot needs them to judge cards like
  Gravity Crush on its view, and the human card picker no longer offers targets the server
  would refuse for the same reason.

## Ulo's M10 requests (reconnect, the back arrow, No Limits)

- **"Reconnect to match" wherever a lost connection shows.** The socket already retries on its
  own (backoff up to 10 s); the button drops the dead connection and dials again at once, and the
  server hands the seat back. It sits in the game menu ("Connection lost. Your seat is held for 2
  minutes."), as a link in the status line, and on Home's match card. The seat is held for the
  usual 120 s, then the game is forfeit.
- **Leaving the board never resigns a running match.** The back arrow, the lobby's back button
  and the menu's Leave game all keep the match going (the confirmation says the clock keeps
  running). Resign is the only way to give up; Leave on a finished game still leaves the lobby.
  A lobby update only opens the lobby screen when this device asked for it (create, join, share
  link, a lobby/game URL) or when the finished game on screen is gone; someone who went Home
  stays there.
- **The way back is on Home and in the lobby.** Home lists what you can return to: the online
  match ("Return to match", with whose move it is and your running clock), the lobby you are
  still in, and a paused bot or pass & play game ("Resume", or "End game" after a confirmation).
  The lobby screen during a match shows the same match card and hides ready/start/settings.
  Home comes back scrolled to the top (where those cards are); other screens get their scroll
  position back (our own restoration: `history.scrollRestoration = 'manual'`).
- **Games on this device wait for you.** Leaving a bot or pass & play game's screen (back arrow,
  Home, Settings) pauses it: the move clock holds its remaining time and the bot does not move.
  Coming back resumes both. Such a game lives in memory only, until the page closes or another
  game starts.
- **One game at a time.** Starting a bot or local game, creating or joining another lobby, or
  playing the How to play game while you are in a lobby asks first: "Leave lobby X?", or "Resign
  your online match?" when one is running. A Codex preview or the sandbox borrows the board and
  gives the game back afterwards (an online match keeps receiving updates meanwhile).
- **No Limits is the third Mythic (EFF-M03, piece `L`).** An instant Effect that summons it where
  the other two arrive: the empty centre of your third rank (d3/e3, d6/e6), else the nearest empty
  squares. The Mythic weight is per rarity, so a Mythic still turns up about once in 15 games; each
  of the three is a third of those. Plan.md A9 has the card row and the rules.
- **No borrowed names.** The request was a nod to a well-known anime's cyberware. The game never
  uses that show's, its hero's or its condition's names: the effect is **Overdrive**, the drawback
  **burnout**, the state after it **haywire**. "No Limits" is a plain phrase and stays.
- **The dash.** Its move is up to 7 steps, each one square forward, back, left or right onto an
  empty square, never back over its own trail; it may stop after any step. It never passes
  through a piece. It captures only diagonally, and only with its first step or its seventh ("its
  first and last move of the 7" read as step 1 and step 7, so a shorter dash can't end in a
  strike unless it is a single strike). A seventh-step strike needs six quiet steps before it; a
  double strike is strike, five quiet steps, strike. A first-step strike may end the dash or start
  a run. Kings are never struck.
- **One action, any valid path.** A dash is one `DASH` action carrying the whole path. The legal
  list has one entry per outcome (where it stops, what it strikes), each with a path that gets
  there; the server runs the player's path when it is a valid way to that outcome and the listed
  one otherwise, so a stale or tampered path can never do more than the rules allow.
- **What it crosses doesn't notice.** Traps, zones and other move hooks trigger only on the square
  it stops on; squares it only ran across trigger nothing (it is too fast to catch). Zone capture
  hooks run for each piece it struck. A strike that is intercepted (a parry, a Counter) ends the
  dash there: the piece stays on the square it struck from, or is destroyed by a reversal. A
  parrying Parry Terry can only be struck by a one-step dash, never as part of a run.
- **Check is its diagonal neighbours.** It gives check like a one-step diagonal striker: a king on
  one of the four diagonal squares next to it is in check. A seventh-step strike from afar is
  never check (kings can't be struck anyway, and seven-step threats on every king move would make
  check unreadable). Slowed or a Quagmire limit it to one step; inside a realm it makes plain
  one-square moves.
- **Parity.** Each straight step changes square colour and a diagonal one doesn't, so a single
  strike (step 1 or step 7) always takes a piece on the colour No Limits stands on, and the second
  strike of a double always takes one on the other colour. A natural rule of thumb for both
  players; nothing enforces it separately.
- **Heat and burnout.** Its `overdrive` status holds its heat, 0 to 3. Each owner turn with a dash
  adds 1 (a second dash in the same turn, from an extra move, adds nothing); each owner turn
  without one takes 1 off, so a red-hot No Limits cools 3, 2, 1, 0 over the turns it sits out. A
  dash at 3 heat burns it out: "Haywire!", the heat resets and the opponent controls it for their
  next two turns (it then comes back, cool). Dashes made while the opponent controls it add no
  heat. A thermometer badge shows the heat (1-3) and glows red at 3, when the dash bar warns
  before the dash that would burn it out (and says that a turn without a dash cools it).
  - How it got here (Ulo's follow-ups): first three dashes in a row, cooling straight to 0 after a
    turn without one, and one turn of haywire; then two in a row and two turns; now 3 heat that a
    turn without a dash only lowers by 1, and two turns. The numbers live in `HEAT_MAX` and
    `BURNOUT_TURNS` (`shared/src/engine/mythic.ts`); every text that mentions them (card text,
    dash bar, log, banner) reads them from there.
  - With the slow cooling, resting a red-hot No Limits for one turn buys exactly one more dash (3,
    rest to 2, dash to 3, and the next dash burns it out), so dashing with it most turns still
    ends in a burnout; it just takes some planning.
- **The opponent never watches it run.** The owner builds the dash on their own screen (tap the
  piece, then step by step: numbered spectrum squares, strikes outlined in pink, Undo step,
  Cancel; or one tap on a far square fills in the route with the fewest strikes) and nothing is
  sent until Go. Both players then see it replayed in Overdrive: the world drains of colour behind
  scanlines, time stops with a shock ring, the piece blinks through its path one beat per step
  (strikes hit-stop with a blade cut), every square it leaves keeps a neon afterimage in spectrum
  order, and colour snaps back where it stops. Reduced motion: no travel, the path lights up. In
  Fog of War a dash is shown only if every square of its path is visible (the same rule as every
  other event); otherwise the board just updates.
- **The bot dashes too.** Its search treats a dash like any move, and it never makes the dash that
  would burn its No Limits out unless nothing else is legal.
- **Keeping the bot quick with several No Limits on the board.** The slow suite's Mythic-heavy bot
  fuzz timed out after the first commit: with three No Limits a side, Club took 30-60 s and Expert
  up to 150 s per move. Each dash that strikes on step 1 can run on to dozens of squares, and a
  No Limits can strike from across the board on step 7, so the capture search chased chains of
  long-range strikes up to 19 plies deep. Changes (none of them change the rules or the moves
  the game generates):
  - A dash that strikes on step 1 and then runs on counts as a quiet move for move ordering and
    pruning, and the capture search leaves it out. The one-step strike on the same piece is
    always generated too and stands for the capture.
  - The capture search considers long-range strikes (step 7, or two strikes in one dash) only in
    its first two plies; deeper, only one-step strikes. It also asks the move generator for
    strikes alone (`genPseudo(pos, side, 'strikes' | 'near')`), so it no longer builds every
    quiet dash just to drop it.
  - Looking for step-7 strikes, the generator stops following a path once it can no longer end
    next to an enemy piece it hasn't struck yet (distance plus the board's colouring). The moves
    it lists are exactly the same; a differential check over 3 000 random positions with No
    Limits on both sides matched move for move.
  - The fixed-depth levels (Beginner to Expert) score every root move so their noise can pick
    among them. A move more than twice the noise below the best can never be picked, so it now
    only gets an upper bound (a null-window search) instead of an exact score. The noise still
    chooses among the same moves with the same odds; this alone makes those levels 3-10x cheaper,
    in plain chess too.
  - A node cap (300 000) on those levels, and in the app their thinking time too (the clock
    minus 2.5 s, or 12 s without one; before, only Master and Grandmaster watched it): when a
    search would run past either, the bot plays from the last depth it finished. Plain chess
    stays far below both (about 11 000 nodes for Expert on a busy middlegame).
  - Result: Club about 1 s and Expert about 0.6 s on the crowded test board (three No Limits a
    side, 150 moves to choose from); the whole Mythic-heavy fuzz batch runs in 15 s.
- **Codex demo.** No Limits' preview uses its own position (a black knight landed on e4, diagonal
  to d3) so it can show the whole idea: arrive, strike on step 1, run, strike on step 7.
