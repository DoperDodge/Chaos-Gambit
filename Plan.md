# CHAOS GAMBIT — Build Plan

> **Working title.** Rename freely (`CHAOS GAMBIT`, `chaos-gambit`, `@cg/*`).
> Written for **Claude Code running Opus 5.5**. The human is Ulo (DoperDodge): intermediate solo dev, comfortable with React + Vite + TypeScript + Express + WebSocket and **Railway with a multi-stage Dockerfile**. He tests on **iPad, phone and desktop**. Everything here is meant to be followed without asking him questions.

---

## 0. How to work from this file

1. Read this whole file once. Then create a root `CLAUDE.md` (≤150 lines): run/test/build commands, the repo map from §3, the determinism rules from §7.1, and a pointer to `docs/DECISIONS.md`. Keep it current.
2. Work **milestone by milestone** (§13). A milestone is done only when its acceptance list passes, `npm test` and `npm run build` are green, and it is committed. Add 3–6 lines to `docs/PROGRESS.md` per milestone.
3. **Vertical slice before bulk content.** M4 must prove the four hardest mechanics (sub-board realm, two-phase ritual, face-down counters, occupancy zones) using the four anchor cards in §8.6 *before* any of the other 246 cards are written. If the architecture is wrong, it must break there, not at card 180.
4. Do not ask Ulo about anything this file already decides. Where it is ambiguous, take the default in §2, record it in `docs/DECISIONS.md`, keep going. Stop and ask only for: Railway access, and licensing of third-party art/audio.
5. Verify by running things: tests, bot simulations, and **screenshots at the viewport sizes in §10.1**. Do not mark UI work done from reading code.
6. TypeScript `strict`, no `any`, no `Math.random` / `Date.now` inside `shared/` (§7.1). Cross-platform scripts only (Ulo is on Windows/iPad too): no bash-only npm scripts.
7. Use a task list. Prefer many small verified steps over big unverified ones. Commit at the end of each milestone and after any risky refactor.

---

## 1. Vision & pillars

Chess, but each player carries up to **three cards** that bend the rules. A **wheel** hands cards out. Cards set traps, reshape the board, open sub-boards, sacrifice pieces for power, and sometimes backfire. It should feel like a roguelite layered on real chess: random draws, risk/reward, comeback plays, bluffing. The king, mate and tactics still decide the game.

Pillars:
1. **Chess stays legible.** Any position must be readable at a glance: active effects are always visible in an Effects panel and on the board.
2. **Every card is a story.** Understandable in 3 seconds; its animation explains what happened.
3. **Hidden information.** Hand contents, face-down Traps/Counters and trap squares are secret. Bluffing matters.
4. **Chaos with counterplay.** Randomness is fine; unanswerable randomness is not. Every Legendary has an answer.
5. **Plays anywhere.** One codebase: iPad, phone, desktop, touch and mouse, Railway-hosted.

Out of scope for v1: accounts, ranking, public matchmaking, AI opponent for players (a dev-only bot exists for testing), spectators, in-game text chat (a small fixed emote set is a stretch), deck-building. Stretch: sound, replays, Redis persistence, PWA install polish.

---

## 2. Locked decisions & default assumptions

Ulo's spec is the source of truth. Where his wording was ambiguous I chose a default (marked ⚠). All are config values or one-line changes. Log each in `docs/DECISIONS.md`.

| # | Topic | Decision | Config |
|---|---|---|---|
| 1 | Players | 2 per game; colors random unless host picks | `settings.color` |
| 2 | "Turn" | One player's turn. **Own turn N** counts only that player's turns (1-indexed). **Round** = both players have taken one turn. | – |
| 3 | Wheel ⚠ | Normal mode: at the start of your own turn when `ownTurn % 2 === 0` (turns 2, 4, 6…) you roll the wheel and get one card. | `wheelEvery: 2` |
| 4 | Item slots | 3 held cards (Bandolier can add a temporary 4th). | `slots: 3` |
| 5 | Wheel odds | Weights Common 50 / Rare 30 / Epic 15 / Legendary 5. Wheel has 20 wedges (10/6/3/1) so the picture equals the odds. Pity: after 5 spins in a row with no Epic+, the next spin doubles Epic and Legendary weights; resets on Epic+. | `wheelWeights`, `pityAfter: 5` |
| 6 | Full hand | Wheel still spins. Then the owner must **Swap** (discard one held card for the new one) or **Decline** (new card discarded). | – |
| 7 | Duplicates | You may get the same card again, **never** while you hold it in hand, have it set face-down, or have it primed/pending. Opponent's cards are irrelevant. | – |
| 8 | Redraw ⚠ | Every 20 own turns you bank a Redraw token (max 1). Spend it during your turn before moving: discard all held cards and draw **3 new** (fills all slots), distinct, excluding the cards just discarded. Shown as three quick wheel spins. Face-down set cards are unaffected. Doesn't count as your card play. | `redrawEvery: 20` |
| 9 | Cards per turn | 1 (some cards raise it). Setting a Trap/Counter counts as the play. | `cardsPerTurn: 1` |
| 10 | Order | Cards first, then exactly one chess move; the move ends the turn. Cards flagged `consumesMove` (e.g. Snipe) replace the move. | – |
| 11 | Kings | Immune to every card effect (destroy, freeze, push, transform, control, swap) **unless the card text names the King**. Zones may be placed over kings but never affect them. | – |
| 12 | Counter scope ⚠ | A Counter works on **exactly the rarity one tier above its own** (Common→Rare, Rare→Epic, Epic→Legendary). Legendary Counter works on anything. Tighten or loosen via each card's `negates` field. | per card |
| 13 | Opponent's wheel | Public: opponent sees the **rarity** you landed on, never the card. | `publicRarity: true` |
| 14 | Classes ⚠ | Eight proposed class names: **Stage, Trap, Attack, Effect, Counter, Ritual, Realm, Chaos** (display names live in `classMeta.ts`; rename = one file). | – |
| 15 | Face-down cap | Max 2 face-down set cards (Traps + Counters) per player. A Counter expires after 10 own turns unused. | `faceDownMax: 2`, `counterExpiryTurns: 10` |
| 16 | Wins | Checkmate (see §4.3), resignation, timeout, forfeit after 120 s disconnected. | – |
| 17 | Draws | Stalemate (see §4.3), agreement, insufficient material, threefold repetition (hash includes effects), 100 plies without capture/pawn move/card played. | `noProgressPlies: 100` |
| 18 | Timer | Off by default. Lobby option: per-move timer 30/60/120 s. Paused during wheel animation + Swap/Decline (max 20 s). | `timer` |
| 19 | Modes | `normal` (above), `chaos` (wheel every turn, Legendary weight 8), `pure` (no cards). Defined as `GameConfig` objects; add modes without touching the engine. | `modes.ts` |
| 20 | Card art | Procedural: rarity frame + class glyph + per-card icon (inline SVG/emoji) + seeded gradient. No AI art in v1. | `artSeed` |
| 21 | Pieces | Custom SVG or a permissively licensed set; credit it on `/credits`. | – |
| 22 | Persistence | None. Games live in memory on one Railway instance; a restart drops active games and the client handles that gracefully. | – |

---

## 3. Tech stack & repo layout

- **Node 22**, **TypeScript strict**, **npm workspaces**: `shared`, `server`, `client`.
- **client**: React 18 + Vite + Zustand (state) + Framer Motion (UI motion) + CSS Modules with CSS variables (no Tailwind: keep full control of animation). Board = DOM/SVG; VFX = a `<canvas>` overlay. No game engine library.
- **server**: Express (static + `/health`) + `ws` + `zod`. Single process.
- **shared**: the pure game engine, card catalog, wheel logic, protocol types. Imported by both sides; bundled into the server with `tsup` (`noExternal: ['@cg/shared']`).
- **dev/test**: Vitest, Playwright (e2e + screenshots), `chess.js` as a **dev-only oracle** for the base rules (never shipped), `tsx`, `concurrently`, ESLint, Prettier.

```
chaos-gambit/
├─ CLAUDE.md  Plan.md  Dockerfile  railway.json  package.json
├─ docs/            DECISIONS.md  PROGRESS.md
├─ shared/src/
│  ├─ engine/       board.ts movegen.ts rules.ts state.ts actions.ts events.ts
│  │                ops/ (effect primitives)  hooks.ts  realms.ts  mate.ts
│  │                project.ts (per-player redaction)  rng.ts  snapshot.ts
│  ├─ cards/        defs/<class>.ts  catalog.ts  classMeta.ts  glossary.ts  wheel.ts  modes.ts
│  ├─ protocol/     messages.ts (zod schemas, versioned)
│  └─ index.ts
├─ server/src/      index.ts http.ts ws.ts lobby.ts game.ts session.ts limits.ts
├─ client/src/
│  ├─ app/          routes, zustand store
│  ├─ screens/      Home Lobby Game GameOver Codex Sandbox Settings Credits
│  ├─ board/        Board Square Piece useBoardInput targeting/
│  ├─ cards/        Card Hand CardSheet Wheel EffectsPanel
│  ├─ fx/           director.ts  primitives/  cards/<animKey>.ts  canvasLayer.ts
│  ├─ net/          socket.ts reconnect.ts
│  └─ styles/       tokens.css themes
├─ tools/           sim/ (bot simulator)  gen-card-tests.ts
└─ e2e/             playwright specs
```

**Deployment (Railway, multi-stage Dockerfile).** Sketch; adjust so the final image contains only what runs:
```dockerfile
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci
COPY . .
RUN npm run build          # builds shared -> client -> server (tsup bundles shared in)

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production
COPY server/package.json ./package.json
RUN npm install --omit=dev      # ws, express, zod only
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/client/dist ./client/dist
EXPOSE 3000
CMD ["node", "server/dist/index.js"]
```
Keep `@cg/shared` in the server's `devDependencies` (it is bundled in by `tsup`), so the runtime `npm install --omit=dev` never tries to resolve a workspace package. Server listens on `process.env.PORT ?? 3000`, host `0.0.0.0`. `railway.json`: Dockerfile builder, healthcheck path `/health`, restart on failure. Same origin serves the SPA (with history fallback) and the WebSocket at `/ws`, so no CORS. Client builds the WS URL from `location` (`wss:` on https).

---

## 4. Rules spec — chess layer

### 4.1 Baseline
Full standard chess: castling, en passant, promotion (player chooses), check, checkmate, stalemate. The engine is **custom** (cards break assumptions that chess libraries make). Use `chess.js` only in tests as an oracle (§12).

### 4.2 Modifier-aware movement
Move generation takes `(board, piece, modifiers)` where modifiers come from statuses, zones, transforms and rule overrides. Pseudo-legal moves are filtered by "own king not attacked afterward". **Attack detection must use the same effective movement** (Ghost, transformed type, Warrior King, Controlled pieces, Hole/Wall/Rubble squares), or check detection will be wrong. A **Controlled** piece moves for its controller and uses the controller's pawn direction.

### 4.3 Check, mate and stalemate *with cards*
Cards can rescue you, so mate is evaluated in two steps at the start of a player's turn (after wheel/redraw):
1. Compute legal chess moves. If in check with none → *candidate mate*. If not in check with none → *candidate stalemate*.
2. For a candidate, run `rescuePossible`: for each held, unlocked card with `canPlay` true, try its valid target combinations (cap 200 per card, cloned state, throw-away RNG); also count primed activations. If any attempt leaves the player with ≥1 legal move (and not in check, for mate) → **Last Chance**: the game continues; the player must play a card that fixes it or resign (minimum 60 s even with timer off, then lose/draw). If no card can fix it → the game ends immediately.
3. Enemy face-down Counters may cancel the rescue. That is intended.

### 4.4 Card-induced illegal states
- After a card resolves, **your own king must not be in check**. Deterministic cards are pre-validated by `canPlay` (the card is greyed out with a reason). Random effects re-resolve with the next RNG draws up to 25 times; if none is valid the card **fizzles** (consumed, toast "Fizzled").
- A card may put the **enemy** king in check, or even mate them. That is allowed.
- Castling rights and en-passant targets are cleared by any effect that moves pieces other than by chess moves.

---

## 5. Turn structure & card economy

```
TURN_START   tick start-of-turn durations/hooks
             if ownTurn % wheelEvery === 0     -> pendingWheel (server rolls)
             if ownTurn % redrawEvery === 0    -> redrawTokens = min(1, +1)
             compute mate/stalemate (§4.3)
MAIN         play up to cardsPerTurn cards (any order of free actions),
             then exactly one chess move   -> ends the turn
TURN_END     tick end-of-turn durations/hooks, occupancy counters, expiries
             game-end checks, pass turn
```

**Wheel flow (server-authoritative).**
1. Server rolls rarity (weights + pity) → picks a wedge of that rarity → picks a card from the eligible pool of that rarity (excluding held/set/primed; if empty step down a rarity).
2. Owner's client animates a full wheel (~3.2 s) landing on the exact wedge; opponent sees a small wheel (~1.5 s) and the landed rarity only.
3. Card-reveal flip (owner sees the card; opponent sees a card back in the rarity color).
4. Free slot → card enters hand. Full hand → **Swap** or **Decline** (§2 #6).
5. If the client disconnects mid-spin, the result is simply in the hand on reconnect.

**Redraw flow.** Button "Redraw" appears when a token is banked. Confirm → discard all held cards → server draws 3 distinct cards (excluding discarded) → three fast spins, rarity public.

**Card lifecycle** (`placement` in the card definition):
- `instant`: resolves, card consumed.
- `set`: face-down on your field (Trap/Counter). Frees a slot. Opponent sees a face-down token and your hand count drop, nothing else.
- `persistent`: leaves a zone/status/trigger with a duration; shown in the Effects panel.
- `primed`: two-phase card (Hercules). Sits in a visible "primed" tray with a countdown until activated or expired.
Consumed cards go to a discard pile and are immediately eligible to be dealt again.

**Visibility table**

| Thing | Owner sees | Opponent sees |
|---|---|---|
| Hand contents | yes | **no** (count only) |
| Wheel result | card | rarity only |
| Face-down card | identity + where | token only |
| Trap square / mine positions | yes | **no** |
| Played face-up card | yes | yes (full reveal + animation) |
| Zones/statuses from face-up cards | yes | yes |
| Fog of War victim's hidden pieces | – | **not sent** |
| Peek / Alarm Bell / All-Seeing Eye reveals | – | grants the *caster* a view of the opponent's hand/set cards for its duration |

---

## 6. Durations & timing semantics

| Unit | Meaning |
|---|---|
| `N turns` (default) | The effect owner's own turns. Decrements at the end of each of the owner's turns. |
| `N enemy turns` | Decrements at the end of the opponent's turns. |
| `N rounds` | Survives N **round boundaries** (a boundary = after the second player's turn). |
| Status "Frozen N turns" | The *affected piece's owner's* next N turns. |
| Occupancy ("stays N turns", e.g. Graveyard) | A per-piece counter. +1 at the end of the piece-owner's turn if the piece ended it on a zone square; reset to 0 if it ended a turn off-zone; the effect triggers when it reaches N. So with N=3 the piece can still leave on its next two turns. |
| Realms | **Pause the main board**: no durations tick, no triggers fire, no occupancy counts on the main board while a Realm is active. |

---

## 7. Engine architecture (`shared/`)

### 7.1 Determinism rules (non-negotiable)
- The engine is pure: `apply(state, action) → { state, events }`. No I/O, no `Date`, no `Math.random`, no iteration order that depends on object/Set insertion order (use arrays + stable ids).
- PRNG: `sfc32` seeded per game from `crypto.randomBytes` **on the server only**. RNG state lives in `state.rng`. All randomness (wheel, chaos cards, realm setup) goes through it. The seed never leaves the server.
- IDs (`pieceId`, `zoneId`, `cardInstanceId`) come from `state.nextId`.
- States are JSON-serializable. A game = `(config, seed, action log)` and must replay bit-for-bit. Add a `replay()` helper and use it in tests.

### 7.2 State sketch
```ts
interface GameState {
  version: number; rng: RngState; nextId: number; config: GameConfig;
  players: [PlayerState, PlayerState];
  boards: Board[];                 // boards[0] = main; realms add temporary boards
  realm: Realm | null;             // at most one, no nesting
  zones: Zone[]; triggers: Trigger[]; hazards: Hazard[]; // hazards = neutral actors (Reaper, Tornado, Dragon)
  reveals: Reveal[];               // Peek / All-Seeing Eye style info grants
  turn: { player: 0|1; ownTurn: [number, number]; round: number; phase: 'start'|'main'|'ended';
          cardsPlayed: number; moved: boolean; extraMoves: number; extraTurns: number; forcedMover?: PieceId };
  history: SnapshotRing;           // last 3 snapshots (Time Rewind) + repetition hashes
  result?: Result;
}
interface Piece { id; type; baseType; color; controller; square: Square|null; moved: boolean;
                  statuses: Status[]; origin: Square; spawnedBy?: CardId; hp?: never }
interface PlayerState { id; hand: CardInstance[]; faceDown: SetCard[]; primed: PrimedCard[];
                        slots; redrawTokens; spinsSinceEpic; captured: PieceRecord[];
                        statuses: PlayerStatus[]; discardCount }
```

### 7.3 Actions (client intents; server validates everything)
`MOVE{from,to,promotion?}`, `PLAY_CARD{cardInstanceId, picks[]}`, `ACTIVATE_PRIMED{primedId, picks[]}`, `WHEEL_CHOICE{swapWith?|decline}`, `REDRAW`, `RESIGN`, `OFFER_DRAW/ACCEPT/DECLINE`, `REALM_MOVE{...}` (same shape as MOVE, scoped to the active realm board), `END_LAST_CHANCE`.

### 7.4 Events (drive animation and the log)
`TURN_STARTED, WHEEL_SPUN{rarity,wedge,(card?)}, CARD_GAINED, CARD_DISCARDED, CARD_PLAYED, CARD_SET{hidden}, CARD_REVEALED, CARD_CANCELLED, PIECE_MOVED, PIECE_CAPTURED, PIECE_DESTROYED, PIECE_SPAWNED, PIECE_TRANSFORMED, PIECE_PUSHED, PIECE_TELEPORTED, STATUS_ADDED/REMOVED/EXPIRED, ZONE_CREATED/TRIGGERED/EXPIRED, TRIGGER_FIRED, REALM_ENTERED/REALM_ENDED, BOARD_ROTATED, HAZARD_MOVED, CHECK, LAST_CHANCE, GAME_OVER, NARRATION`. Every event carries `public: boolean` plus an optional `private` payload; the projection (§7.9) strips what the receiver may not see.

### 7.5 Effect ops (the vocabulary cards compose)
Cards must be built from these, not bespoke engine hacks. Add a primitive when ≥2 cards need it.
- **Board:** `destroy`, `moveFree`, `teleport`, `swap`, `push(dir,n)`, `pull`, `spawn`, `transform(type, duration?)`, `setController(player, duration?)`, `banish(turns)` (off-board storage), `rotateBoard`, `shuffle(squares)`.
- **Status:** `addStatus`, `removeStatus`, `playerStatus` (Silenced, Jammed(class), ExtraCard, SlotBonus).
- **Zones/squares:** `createZone({ squares, duration, owner, rules })` where rules are declarative: `blocksEntry`, `blocksSliders`, `landEffect`, `occupancyKill(n)`, `captureEffect`, `moveCap`, `confine`, `perRound(fn)`. Square flags: Hole, Wall, Rubble, Burning.
- **Triggers:** `registerTrigger({ owner, hidden, on, filter, once, expires, effect })` with hook points `onMove, onLand(square), onCapture, onCapturedPiece, onTurnStart, onTurnEnd, onCardPlayed, onWheel`.
- **Economy:** `rollWheel(player, weights?)`, `grantCard`, `discard(player, which)`, `steal`, `lockCard`, `slotBonus`, `revealTo`.
- **Turn control:** `extraMove(opts)`, `extraTurn`, `forceMover(piece)`, `limitCaptures`, `moveRules(piece, override)`.
- **Realm:** `enterRealm(spec)` (§7.8).
- **Meta:** `cancelCard`, `copyCard`, `rewind(plies)`.
- **Hazards:** neutral actors that act at round boundaries (Grim Reaper, Tornado, Dragon AI).

### 7.6 Resolution pipeline (`PLAY_CARD`)
```
1  validate: phase, ownership, Silenced/Jammed/Locked, cardsPlayed < cap, canPlay(), picks match TargetSpecs
2  pay costs (sacrifice / discard)          -> events; NEVER refunded, even if countered
3  remove card from hand; emit CARD_PLAYED (public) or CARD_SET (hidden)
4  COUNTER WINDOW: enemy face-down Counters in set order; first whose matcher fits fires:
     reveal -> CARD_CANCELLED -> stop (played card is spent, no effect)
5  resolve(): compose effect ops; each emits events
6  post-guard: own king not in check (§4.4)
7  fire onCardPlayed hooks
```
Traps/Counters never go through step 4 when *set*; they fire later from their own hook.

### 7.7 Realms (sub-boards and rule-worlds)
A Realm is `{ kind, boardIndex?, controllers, turnsLeft, firstMover, endWhen, returnMap }`.
- The main board is **frozen** (snapshot kept). Sub-board realms get a fresh `Board` and a **list of borrowed pieces** with `returnMap: pieceId → original square`.
- Rules inside: standard movement; **no kings, castling, en passant or promotion**; **no card plays by either player**; face-down Counters/Traps are inert and do not tick; per-move timers still run.
- On exit: surviving borrowed pieces go back to their original squares (guaranteed empty because the main board was frozen); pieces killed in the realm are removed from the main board and pushed to `captured` with `fate: 'realm'`. Then the main board resumes exactly where it paused. The player who played the card **continues their turn** (they still make their normal chess move).
- Rule-world realms (Ceasefire, Great Divide, Chrono Bubble) don't open a board; they add a rule override with a duration.
- Realm randomness: seeded RNG; setup retries (≤25) if the random start leaves a piece immediately capturable when that would be unfair (see card text).

### 7.8 Mate/escape search
`rescuePossible` (§4.3) must stay under ~50 ms on mid-range mobile hardware. Cap combinations, short-circuit on first success, memoize move generation per cloned state.

### 7.9 Projection / redaction — the anti-cheat core
`projectFor(state, playerId): PlayerView` is the **only** thing sent to clients. `PlayerView` is a distinct TypeScript type from `GameState` so leaks fail to compile. Rules:
- Opponent hand → `{ count }`. Opponent face-down → `{ count }`. Opponent primed cards are public (face-up).
- Trap squares, attached-trap pieces, secret mines → only for their owner.
- Fog of War → pieces outside the victim's vision are removed from their view and from their events.
- RNG state, seed, pending wheel card id (for the opponent), deck pool → never sent.
- Events are redacted per receiver (e.g. `CARD_SET` for the opponent has no square or identity).
- **Test it** (§12): serialize both views after random play, grep for forbidden ids/squares.

### 7.10 Performance budget
Legal-move gen ≲ 2 ms mid-game; card `canPlay` ≲ 5 ms; `projectFor` ≲ 2 ms; state JSON ≲ 20 KB.

---

## 8. Card system

### 8.1 Definition schema
```ts
type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
type CardClass = 'stage'|'trap'|'attack'|'effect'|'counter'|'ritual'|'realm'|'chaos';

interface CardDef {
  id: string;                       // 'STG-R01' (class prefix + rarity letter + index), see Appendix A
  name: string; rarity: Rarity; class: CardClass;
  text: string;                     // exact rules text from Appendix A
  placement: 'instant'|'set'|'persistent'|'primed';
  consumesMove?: boolean;           // replaces the chess move (e.g. Snipe)
  targets: TargetSpec[];            // ordered prompts; [] if none
  negates?: { rarity: Rarity[]; class?: CardClass[]; mustTargetOwner?: boolean }; // Counters only
  canPlay(ctx: PlayCtx): false | true; // cheap, deterministic; must not read opponent's hidden info
  resolve(ctx: ResolveCtx, picks: Pick[]): void;     // composes effect ops (§7.5)
  autoPick?(ctx: PlayCtx, rng: Rng): Pick[] | null;  // REQUIRED if usable by Wild Card / Wild Magic
  anim: AnimSpec;                   // §11
  tags?: string[];                  // 'random' | 'sacrifice' | 'zone' | 'hidden' | ...
}

type TargetSpec =
  | { kind: 'ownPiece'|'enemyPiece'|'anyPiece'; filter?: PieceFilter }
  | { kind: 'emptySquare'|'square'; filter?: SquareFilter }
  | { kind: 'area'; w: number; h: number }          // anchor + preview
  | { kind: 'line'; axis: 'rank'|'file'|'either' }
  | { kind: 'squares'; n: number; filter?: SquareFilter }
  | { kind: 'pieceType'; allowed: PieceType[] }
  | { kind: 'heldCard' | 'capturedPiece' }
  | { kind: 'choice'; options: string[] };
```
One generic target picker in the client renders any `TargetSpec` (§10.4). **Do not write per-card UI.**

### 8.2 Classes

| Class | Fantasy | Visibility | Lifecycle |
|---|---|---|---|
| Stage | Terrain and zones | public when played | persistent |
| Trap | Ambushes on the board | hidden until sprung | set → trigger |
| Attack | Direct action against enemy pieces | public | instant / delayed |
| Effect | Buffs, utility, card economy | public | instant / persistent |
| Counter | Answers to cards | hidden until fired | set → cancel |
| Ritual | Pay a price for power | public | instant / primed |
| Realm | Sub-boards and rule-worlds | public | realm / ruleset |
| Chaos | Dice, gambles, wild randomness | public | instant / persistent |

### 8.3 Rarity guardrails (follow when implementing and when tuning)

| Rarity | Power budget |
|---|---|
| **Common** | One piece or one square. ≤3 turns. Never destroys a non-pawn piece. Small, readable. |
| **Rare** | Small area or conditional kills (pawns/minors with a setup). 3–6 turns. Answerable by a Common Counter. |
| **Epic** | Can destroy any non-king piece, but with a cost, delay, telegraph or condition. Board-wide effects. 3–5 rounds. |
| **Legendary** | Game-warping. Every Legendary has counterplay: a Legendary-tier Counter exists, and each must be fair to the opponent's *experience* (clear animation, no unwinnable lockouts). |

### 8.4 Keyword glossary (use exactly these meanings)

| Keyword | Rule |
|---|---|
| **Piece** | Any non-king piece unless text says King. |
| **Adjacent** | The 8 neighboring squares. **Area W×H** = axis-aligned rectangle. |
| **Destroy** | Remove from board; add to owner's `captured` list (revivable). **Sacrifice** = destroy your own piece as a cost (ignores Shield, never refunded). |
| **Frozen N** | Can't move or capture for the owner's next N turns. Still blocks and can be captured. |
| **Shielded** | Can't be captured, destroyed by an instant card effect, or targeted by enemy Attack cards. Timers ignore Shield: Doomed, Fuse and zone occupancy kills (e.g. Graveyard) still apply. |
| **Hasted** | After moving, may make one more **non-capturing** move with the same piece (once per turn). |
| **Ghost** | Moves through other pieces (still can't land on friendly pieces; captures as normal). Knights unaffected. |
| **Marked** | Flag, default 6 turns. Marked pieces can't be Shielded or Cloaked. Other cards read it. |
| **Doomed(n)** | Destroyed at the end of its owner's nth turn unless it captures first (capturing clears it). Ignores Shield. |
| **Slowed** | Sliders (rook/bishop/queen) move at most 1 square. |
| **Disarmed** | Can't capture. |
| **Silenced** | Player can't play any cards. **Jammed(class)**: can't play that class. |
| **Locked** | A held card is unplayable for N turns. |
| **Hole** | No piece may end a move there; sliders may pass over. |
| **Wall** | Impassable and unlandable; knights jump over it. |
| **Rubble** | Sliders can't enter or pass; other pieces can. |
| **Burning** | Can't be entered; a non-king piece on a square when it ignites is destroyed. |
| **Controlled** | Piece moves for its controller (uses controller's pawn direction) until the effect ends, then reverts. |
| **Banished** | Off-board storage; returns to its square (or nearest empty) when the timer ends. |
| **Decoy** | A real pawn with `noPromote` and an expiry. |
| **Fuse(n)** | Visible countdown attached to a piece. |
| **Telegraphed** | A pending effect visible to both players. |
| **Random** | Always the seeded server RNG. |
| **Roll the wheel** | Run a normal wheel spin immediately (full-hand rules apply). |

### 8.5 Counter matching
Counters are `set` cards that **auto-fire** (no prompt, no latency). Matching uses `negates` plus the played card's `class`, `rarity` and whether it targets the Counter owner's pieces/squares. If several match, the one set first fires. A Counter that fires is revealed to both players, the played card is spent without effect, and any sacrifice cost it paid is lost. Rare/Epic/Legendary Counters follow the ladder in §2 #12. Realm cards can only be cancelled when they are *played* (at step 4), never mid-realm.

### 8.6 Anchor cards — specify exactly; build these first (M4)

**Counter (CTR-C01, Common).** Played during your turn → `set` face-down (counts as your card play). Opponent sees a face-down token and your hand count −1, nothing else. Lives up to 10 own turns. Fires when the opponent plays a **Rare Attack card targeting any of your pieces**: before it resolves, flip the Counter (reveal animation), emit `CARD_CANCELLED`, the Attack card is spent with no effect. Doesn't fire on Epic/Legendary, or on non-Attack cards.

**Graveyard (STG-R01, Rare).** Choose a 2×2 area fully on the board. Zone lasts 6 turns. Occupancy rule (§6): a non-king piece (either color) that ends **3** of its owner's turns on a zone square is destroyed; leaving resets the counter. Show tinted squares and per-piece pips (1/3, 2/3). Shield does not prevent this (it is a timer, not a capture) — document it in the card's long text.

**Hercules (RIT-E01, Epic) — two phases.**
1. *Play:* sacrifice a chosen pawn (requires ≥2 pawns). Card becomes `primed` with a **2 own-turn window**, visible to both with a countdown. The sacrifice is paid immediately and is not refunded if the card later expires.
2. *Activate* (free action, not a card play, only during the window): choose a **different** pawn → it becomes a Queen for **5 own turns** (ring countdown on the piece), then reverts to a pawn on its current square. If it reverts on its far rank, normal promotion applies. If the Queen-form is captured, it is simply lost.
If the window expires unused, Hercules fizzles. Only the *play* step can be countered.

**Ambush (RLM-L01, Legendary).**
- *Preconditions:* enemy has ≥1 non-pawn non-king piece; you have ≥3 non-king pieces that can form a valid trio (≤1 pawn). Else greyed out.
- *Setup:* the enemy piece **E** = random enemy non-pawn non-king piece. Attackers **A** = 3 random non-king pieces of yours, at most 1 pawn. Fresh blank 8×8 sub-board; A placed randomly on your three nearest ranks (a pawn goes on its starting rank); E placed randomly on the three farthest ranks, on a square **not attacked** by any attacker at the start (retry ≤25).
- *Play:* you control A, the **opponent controls E**. You move first. Standard movement; no kings, castling, en passant, promotion or cards. Realm ends when: E is captured, all of A are captured, or **after your 7th turn** (the opponent does not reply to your 7th).
- *Aftermath:* survivors (including E, if alive) return to their original squares; killed pieces are gone for good. The main board resumes unchanged otherwise, and you still make your normal chess move this turn. Note that a lost attacker can expose your own king; you must handle that check with your move.
- *Presentation:* board "folds out" into the sub-board, vignette, 7-pip turn ring, pieces visibly fly back at the end (Legendary cinematic, §11).

### 8.7 Cards that demand engine capabilities (build these capabilities by M4/M5, not at the end)

| Capability | Cards that need it |
|---|---|
| Sub-board realms + piece borrowing | Ambush, Skirmish, Pawn Brawl, Cavalry Clash, Underworld Duel, Gladiator Pit, Dragon's Lair |
| Neutral hazard actors with deterministic AI | Grim Reaper, Tornado, Dragon's Lair |
| Controller swap + revert timers | Charm, Possession, Turncoat, Conversion Ritual, Allegiance Flip |
| Per-receiver view redaction | Fog of War, all face-down cards, No Man's Land, Alarm Bell |
| Board rotation / transform of coordinates | World Spin |
| Snapshot ring & rewind | Time Rewind |
| Extra move / extra turn / forced mover | Time Stop, Double Move, Chrono Bubble, Quick Step, Compulsion |
| Off-board storage with timed return | Banish, Oubliette, Pocket Dimension |
| Cancel / copy a card in flight | all Counters, Stolen Fate, Mirror Ward |
| `autoPick` for random targeting | Wild Card, Wild Magic, Wheel of Gods |
| Mega wheel with custom outcomes | Altar of Fate, Wheel of Gods, Deck of Many Things |
| Captured-piece lists (revival) | Recruit, Reanimate, Phoenix Rite, Underworld Duel, Rite of Resurrection |

---

## 9. Multiplayer (lobby + Railway)

**Flow.** Home → *Create lobby* (host) or *Join* (enter code or open a share link `/?join=ABCDE`) → Lobby (both ready) → Game → Game over (Rematch / Leave). Optional *Public lobbies* list on Home (host toggles "public"); private by default. Display name only, stored in `localStorage`.

**Host settings.** Mode (normal/chaos/pure), color, timer, "disable Legendary" casual toggle.

**Codes.** 5 chars from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`. Lobbies are GC'd 15 min after emptying.

**Protocol (zod, versioned `v:1`).**
- Client → server: `hello{name, sessionToken?}`, `lobby.create{settings}`, `lobby.join{code}`, `lobby.leave`, `lobby.settings{patch}`, `lobby.ready{ready}`, `lobby.start`, `lobby.list`, `game.action{expectedVersion, action}`, `game.resign`, `game.draw{offer|accept|decline}`, `game.rematch`, `ping`.
- Server → client: `welcome{playerId, sessionToken}`, `lobby.state`, `lobby.list`, `game.start{view}`, `game.update{version, view, events[]}`, `game.error{code, message}`, `game.over{result, reveal}`, `pong`.
- Each update carries the **full redacted view plus redacted events**. Simple and desync-proof. Reject actions whose `expectedVersion` ≠ current (double-submit safe).

**Reconnect.** `sessionToken` (128-bit random) in `localStorage`; the server maps token → seat. On disconnect the opponent sees "Opponent disconnected (120 s)"; after 120 s forfeit. Client reconnects with exponential backoff and on `visibilitychange`/`online` events (iOS backgrounds sockets). Heartbeat ping/pong every 25 s to survive proxy idle timeouts.

**Hardening.** Validate every message with zod; max payload 16 KB; 20 msgs/s per socket; ignore actions out of turn; never trust client-computed legality (clients compute it only to highlight). Server is the only place that holds the RNG seed.

**Railway.** One instance, in-memory games, `/health`, restart on failure. **Deploy at M3** (plain chess) and re-verify from a phone at each later milestone. Document the Railway steps in README.

---

## 10. Client / UI

### 10.1 Viewport matrix (screenshot all of these in Playwright for M2, M4, M8)
| Device | Size |
|---|---|
| Phone portrait | 360×640, 390×844, 430×932 |
| Phone landscape | 844×390 |
| iPad portrait / landscape | 820×1180 / 1180×820 |
| Desktop | 1280×720, 1920×1080 |
Test engines: Chromium + WebKit (WebKit catches iOS Safari quirks).

### 10.2 Layouts
- **Desktop / iPad landscape:** board centered at `min(100dvh − chrome, 100dvw − rails)`; left rail = opponent panel (name, timer, hand count, face-down count, their revealed effects) + log; right rail = your panel (hand fan of 3 cards, wheel status, Redraw, Effects panel).
- **iPad portrait / large tablets:** board full width; opponent bar above; your hand tray + Effects chips below.
- **Phone portrait:** opponent bar → board (full width, ≥44 px squares at 360 px) → your bar + hand tray with compact cards. Tap a card → bottom sheet with full text and *Play / Set*. Effects shown as horizontally scrollable chips; tap a chip to highlight its squares.
- **Phone landscape:** board left, hand + menu right.
Use `100dvh`, `env(safe-area-inset-*)`, `viewport-fit=cover`, `touch-action: manipulation`, `overscroll-behavior: none`, and no hover-only affordances.

### 10.3 Board input
Tap-select then tap-destination (primary) plus optional drag with a movement threshold; legal-move dots/rings; last-move highlight; check highlight; promotion picker; Pointer Events throughout (mouse/touch/pen). Hit targets ≥ 44 px. Keyboard on desktop: arrows + Enter. Squares have ARIA labels ("e4, white pawn").

### 10.4 Generic target picker
A state machine driven by the card's `TargetSpec[]`: highlights valid targets, dims invalid, shows an instruction line ("Choose a 2×2 area"), live **area preview** following the pointer/anchor, Confirm/Cancel, auto-skips steps with exactly one valid option, supports multi-step prompts (Hercules, Twin Portals, Lasso). Written once, used by all 250 cards.

### 10.5 Card UI
5:7 card. Rarity frame + shape icon (not color alone): Common ⬤, Rare ◆, Epic ✦, Legendary ★. Palette: Common `#9AA3AF`, Rare `#3B82F6`, Epic `#A855F7`, Legendary `#F59E0B` with an animated foil sheen (disabled under reduced motion). Class glyph top-left, name, rules text, flavor optional. Face-down card back per class-agnostic design. Unplayable cards are dimmed with a tooltip/sheet line explaining why.

### 10.6 Effects panel & log
Every persistent effect is a chip: icon, name, owner color, remaining duration, tap → highlight affected squares/pieces. Only face-up effects appear for the opponent's side. The log merges chess moves and card events ("Ulo played Graveyard on e4–f5").

### 10.7 Other screens
Home, Lobby, Game, Game Over (result + reveal of hidden cards), **Codex** (browse all 250 by class/rarity, read text, preview animation), **Sandbox** (dev: single-device two-seat board, inject any card into either hand, step events, replay animations), Settings (animation speed Normal/Fast/Reduced, board theme, piece set, colorblind mode, haptics), Credits.

### 10.8 Accessibility
`prefers-reduced-motion` honored; rarity never color-only; contrast AA; all essential info available as text in the log; large-tap mode.

---

## 11. Animation spec

**Architecture: event-sourced presentation.** Server updates arrive as `(view, events[])`. The client keeps `displayState` (what is on screen) and `authoritativeView`. The **AnimationDirector** plays events as a queue; each animation has `duration`, `blocking` (blocks input), `skippable`, and a `commit` moment where it patches `displayState`. When the queue empties, `displayState := authoritativeView` (self-heal against any bug). Tap/click skips the current animation; "Fast" setting halves times; "Reduced" replaces motion with fades.

**Tier budgets**
| Rarity | Duration | Treatment |
|---|---|---|
| Common | 0.4–0.7 s | card slides to the table, small particle accent, target glow |
| Rare | 0.8–1.2 s | card flip, class-colored zone/flash, short trail |
| Epic | 1.4–2.0 s | board dims slightly, card slam, themed effect + shake (≤6 px) |
| Legendary | 2.5–3.5 s | full cinematic: banner, camera push, bespoke scene, then payoff |

**VFX primitives** (`fx/primitives`): `flash`, `shockwave`, `burst(particles)`, `beam`, `trail`, `crackle`, `zoneFill`, `pieceShake`, `pieceDissolve`, `pieceMorph`, `pieceDrop`, `screenShake`, `vignette`, `banner(title)`, `cardFlip`, `cardBurn`, `cardSlide`, `pip(counter)`. Cards pick primitives via `AnimSpec { template, palette, icon, primitives[], bespoke? }`. Generic templates per class × rarity cover most cards.

**Always bespoke** (all Legendaries + signature Epics): Ambush (board folds into sub-board, return fly-back), World Spin (board rotates, pieces tumble), Grim Reaper, Labyrinth (walls rise), Divine Smite (beam from above), Orbital Lance (laser down a file), Coup d'État (king spin-swap), Time Rewind (reverse trails), Warrior King (aura), Grand Mobilization (pieces drop in), Divine Retribution (counter-flash + reversal), No Man's Land (mines pulse, then vanish), Stolen Fate (card swipe), Rite of Resurrection, Faustian Bargain, Necromancy, Chrono Bubble, Dragon's Lair, Big Bang, Wheel of Gods; plus Meteor Strike, Wildfire, Fog of War, Singularity, Hercules, Phoenix Rite, Possession, Oubliette, Time Bomb, Cavalry Clash, Underworld Duel.

**Also bespoke:** the Wheel (decelerating spin ~3.2 s, pointer flapper wiggle, tick haptic on iOS where supported, rarity burst on landing, card flip), face-down placement (card shrinks to a token), trap spring (token flips, square flashes), Counter fire (flip + "Cancelled" stamp).

**Performance.** Canvas overlay with a particle cap (≤150 on phone, ≤400 desktop), `requestAnimationFrame` only, no layout thrash, `will-change` sparingly. Adaptive: if FPS < 40 for 1 s, drop particle density and screen shake. Target 60 fps on a recent iPad and 45+ on mid phones. Audio is a stretch: add `sfx(key)` hooks now so sound can drop in later (unlock audio on first tap for iOS).

---

## 12. Testing & QA

**Engine**
- **Perft:** match `chess.js` on the start position and the standard perft suite (Kiwipete, positions 3–6) to depth ≥4 with **no cards active**.
- **Differential fuzz:** 10 000 random chess games; at every position the legal-move set equals `chess.js`.
- **Card tests:** every card gets a unit test generated from a skeleton (`tools/gen-card-tests.ts`) plus at least one hand-written assertion of its core rule and one edge case (blocked square, king present, hand full, Counter interaction).
- **Invariant checker** after every action in fuzz runs: exactly one king per color on the main board; no two pieces on a square; no negative/NaN durations; every `controller` valid; zone squares in bounds; realm `returnMap` complete; no state referencing a destroyed piece; JSON round-trips.
- **Replay determinism:** `(config, seed, actions)` replays to an identical state hash.
- **Redaction tests:** after random play, serialize both players' views and assert no hidden card id, trap square, mine position, RNG state or hidden piece appears in the wrong view or its events.
- **Catalog test:** exactly **250** cards; rarity totals **C100/R80/E50/L20**; class totals Stage 35, Trap 34, Attack 37, Effect 58, Counter 22, Ritual 21, Realm 11, Chaos 32; unique ids and names; every card has `anim`; every Common/Rare/Epic Attack-like card that targets pieces respects king immunity.

**Bot simulation (M7).** Bots: `random`, `greedy-capture`, `card-aware` (plays a random playable card with random valid targets). `npm run sim -- --games 5000 --seed 1` writes `reports/balance.md`: crash/invariant count, average game length, stall/draw rate, card play rate, win-rate delta when a card is played (flag |Δ| > 12 %), time-in-Last-Chance, wheel rarity distribution vs target. Treat flagged cards as tuning tasks.

**Server/e2e.** Integration: two WebSocket clients play a scripted game; disconnect/reconnect; out-of-turn rejection; oversized payload rejection. Playwright: create/join lobby, play a few moves, play a card, take screenshots on the §10.1 matrix.

**Manual device pass (M8).** Real iPad Safari, real iPhone Safari, desktop Chrome/Firefox: lobby over Railway, a full game with cards, backgrounding the tab mid-game and returning, rotation, long-press/double-tap behavior.

---

## 13. Milestones

**M0 — Foundations.** Monorepo, strict TS, ESLint/Prettier, Vitest, `npm run dev` (client on Vite + server with proxy for `/ws`), `/health`, `CLAUDE.md`, `docs/`.
*Accept:* clean clone → `npm ci && npm run dev` works; `npm test` and `npm run build` pass.

**M1 — Chess engine (pure, card-ready).** Boards as objects (multi-board ready), modifier-aware movegen and attack detection, all rules in §4.1, FEN in/out, result detection, replay + hashing, RNG.
*Accept:* perft and differential fuzz pass; replay determinism test passes.

**M2 — Responsive board + local play.** Board UI, piece SVGs, tap/drag, highlights, promotion picker, layouts per §10.2, hotseat game.
*Accept:* playable full chess on the full viewport matrix; screenshots reviewed; no scroll/zoom/rubber-band issues on iPad/iOS.

**M3 — Lobby, multiplayer, Railway.** Protocol, lobby/codes/ready/start, authoritative game server, resign/draw/rematch, reconnect, heartbeat, Dockerfile + `railway.json`, **deployed**.
*Accept:* two real devices (e.g. iPad + phone) complete a chess game through the Railway URL; reconnect works after backgrounding; integration + e2e tests pass.

**M4 — Card framework + vertical slice.** Everything in §5 and §7: wheel, hand (3 slots), Swap/Decline, Redraw, hidden info + `projectFor` + redaction tests, effect ops core, zones/statuses/triggers/occupancy, face-down + Counter window, primed cards, hazards, **Realms**, Last Chance, generic target picker, Card/Hand/Wheel/Effects UI, Codex + **Sandbox**. Implement the four anchor cards (§8.6) plus ~8 breadth cards (Buckler, Quick Step, Snare, Mud Patch, Shove, Blood for Cards, Wildfire, Time Stop).
*Accept:* two browsers play a full game with cards over Railway; anchor cards behave exactly per §8.6 (tests for each edge case); redaction tests pass; Sandbox can inject any card; 500-game bot fuzz has zero invariant violations.

**M5 — Card content in waves.** For each wave implement every card (all rarities), its unit test, and a placeholder `anim` (generic template). Keep ops generic; add primitives when ≥2 cards need them.
- 5a: **Effect (58) + Stage (35)**
- 5b: **Trap (34) + Counter (22)**
- 5c: **Attack (37) + Ritual (21)**
- 5d: **Realm (11) + Chaos (32)**
*Accept per wave:* card tests green; a 500-game bot fuzz limited to that wave's classes has zero invariant violations; Codex shows the cards. *Final:* catalog test (250, distributions) green.

**M6 — Animation pass.** VFX library, tier templates for every class, wheel polish, all bespoke Legendaries and signature Epics, reduced-motion, performance budgets met on iPad and a mid phone.
*Accept:* every card has a non-placeholder animation; 60 fps (iPad) / 45+ fps (phone) in the heaviest scenes; skip and Fast work.

**M7 — Balance & stability.** Bot simulator, `reports/balance.md`, tune outliers, stall/draw loop guards, Last Chance edge cases, wheel odds and pity validated against targets.
*Accept:* 5 000-game sim has 0 crashes/invariant violations; no card with |win-rate Δ| > 12 % without a documented reason; average game length sane (document the number).

**M8 — Polish & release.** 60-second how-to-play, Codex finish, settings, PWA manifest/icons (`apple-mobile-web-app-capable`), error boundaries, credits, README with Railway steps, full device pass (§12), final deploy.
*Accept:* manual device checklist signed off in `docs/PROGRESS.md`; fresh deploy works from the README alone.

---

## 14. Risks & mitigations

| Risk | Mitigation |
|---|---|
| 250 bespoke effects explode complexity | Effect-op vocabulary (§7.5), declarative zone rules, generated tests, per-wave bot fuzz |
| Hidden-info leaks | `PlayerView` as a separate type, per-receiver event redaction, redaction tests in CI |
| Rule interactions (zones × realms × rewind × control) | Realms **pause** the main board; Rewind uses full snapshots; invariant checker on every fuzz step |
| Stalling / repetition loops | 100-ply no-progress rule, repetition hash includes effects, balance sim reports stall rate |
| Mobile performance with VFX | Particle caps, adaptive degradation, canvas overlay, test on real devices |
| iOS Safari quirks (dvh, rubber-band, backgrounded sockets, audio unlock) | §10.2 CSS rules, reconnect on `visibilitychange`, WebKit in Playwright, real-device pass |
| Random effects causing illegal states | Own-king guard + re-resolve ≤25 + fizzle (§4.4) |
| Railway restart drops games | Clear client messaging; stretch: persist snapshots |

---

## Appendix A — Card catalog (250)

**ID format:** `<CLS>-<R><NN>` where CLS = STG/TRP/ATK/EFF/CTR/RIT/RLM/CHS and R = C/R/E/L (M = Mythic, added in M9, see A9). Rules text uses the glossary in §8.4. Durations default to the **owner's turns**. "Set" = placed face-down (§5). "Free" = doesn't use your chess move or card play. Totals: **Common 100 · Rare 80 · Epic 50 · Legendary 20** (+ 3 Mythic). Classes: Stage 35 · Trap 34 · Attack 37 · Effect 58 · Counter 22 · Ritual 21 · Realm 11 · Chaos 32 (+ 3 Mythic Effects).

Traps trigger when an **enemy piece lands on the square** (or captures the attached piece) unless the text says otherwise. A trap on a square can only be set on an empty square.

### A1. STAGE (35) — terrain and zones

**Common (12)**

| ID | Name | Rules |
|---|---|---|
| STG-C01 | Mud Patch | Empty square. 3 turns: a piece that ends its move there is Frozen 1. |
| STG-C02 | Bounce Pad | Empty square. 4 turns: a piece that lands there may immediately take a free 1-square step to an empty adjacent square. |
| STG-C03 | Ice Patch | Empty square. 3 turns: a piece that lands there slides 1 extra square in the direction it moved, if empty. |
| STG-C04 | Rubble | Empty square. 3 turns: sliders can't enter or pass through it. |
| STG-C05 | Smoke Bomb | Area 2×2. 2 turns: pieces inside can't be targeted by Attack cards. |
| STG-C06 | Sanctuary Tile | Empty square in your half. 4 turns: your piece standing on it can't be captured by pawns. |
| STG-C07 | Treasure Tile | Empty square. 6 turns: the first piece (either side) to end a move there gives its owner a free card from a Common/Rare-only wheel spin; the tile vanishes. |
| STG-C08 | Pothole | Empty square. 3 turns: Hole (no piece may end a move there; sliders may pass over). |
| STG-C09 | Slime Tile | Empty square. 3 turns: a piece that starts its move on it can't capture that move. |
| STG-C10 | Campfire | Empty square. 3 turns: a piece that ends its move there is Shielded for 2 turns. |
| STG-C11 | Spike Strip | Empty square. 4 turns: a pawn (either color) that moves onto it is destroyed. |
| STG-C12 | Retreat Tile | Empty square. 3 turns: a piece that lands there is pushed 1 square toward its own back rank (if empty). |

**Rare (12)**

| ID | Name | Rules |
|---|---|---|
| STG-R01 | Graveyard | Area 2×2. 6 turns: a piece (either color) that ends 3 of its owner's turns on a zone square is destroyed; the counter resets when it leaves. Kings immune. *(anchor card, §8.6)* |
| STG-R02 | Twin Portals | Choose 2 empty squares. 5 turns: a piece that lands on one is moved to the other if it is empty (once per turn). |
| STG-R03 | Quagmire | Area 3×3. 4 turns: pieces that start a move inside move at most 1 square (knights unaffected). |
| STG-R04 | Permafrost | Area 2×2. 4 turns: a piece that ends its turn inside is Frozen 1. |
| STG-R05 | Rally Ground | Area 3×3. 4 turns: your pawns inside may advance 2 squares (once each). |
| STG-R06 | Magnetic Square | Empty square. 3 rounds: at the end of each of your turns, the nearest enemy non-pawn piece is pulled 1 square toward it if that square is empty. |
| STG-R07 | Conveyor Belt | Choose a rank. 4 rounds: at the end of each round every piece on it shifts 1 file toward the h-file (blocked pieces stay). |
| STG-R08 | Cage Match | Area 3×3. 3 turns: pieces inside can only move to squares inside the area; pieces outside can't enter it. |
| STG-R09 | Great Wall | Choose 4 adjacent empty squares in a straight line. 3 turns: they become Walls. |
| STG-R10 | Mutual Destruction | Area 2×2. 4 turns: a piece that captures on a zone square is destroyed after the capture (both die). |
| STG-R11 | Sanctum | Area 2×2 containing at least one of your pieces. 4 turns: your pieces that end a move inside are Shielded until they leave. |
| STG-R12 | Harvest Field | Area 2×2. 5 turns: each time any piece is captured inside it, the capturing player gets a free Common card. |

**Epic (8)**

| ID | Name | Rules |
|---|---|---|
| STG-E01 | Great Flood | Ranks 4 and 5 flood for 4 rounds. Sliders can't move through or into flooded squares; any piece starting its move on one moves at most 1 square (knights unaffected). |
| STG-E02 | Wildfire | Choose an empty square. 4 rounds: it ignites; at the end of each round fire spreads to all adjacent squares. Burning squares can't be entered; a non-king piece on a square when it ignites is destroyed. |
| STG-E03 | Iron Curtain | 4 turns: enemy pieces that start their move outside your first two ranks can't capture on those ranks, except knights. |
| STG-E04 | Fog of War | 3 rounds: the enemy only sees squares within 2 of their own pieces; hidden pieces are not sent to their client. Legal moves are unaffected. |
| STG-E05 | Reverse Gravity | 3 rounds: all pawns (both sides) move and capture toward their own back rank; a pawn that reaches it is Frozen until the effect ends (no promotion). |
| STG-E06 | Eclipse | 3 rounds: no piece may capture on a light square. |
| STG-E07 | Singularity | Empty square. 3 rounds: at the end of each round all non-king pieces within 2 squares are pulled 1 square toward it (nearest first; blocked pieces stay); a piece pulled onto it is destroyed. |
| STG-E08 | Bloodsport Arena | Area 4×4. 4 rounds: when a piece captures inside the arena, its owner immediately gets a free extra non-capturing move. |

**Legendary (3)**

| ID | Name | Rules |
|---|---|---|
| STG-L01 | World Spin | Rotate the entire board (pieces, zones, statuses) 90° clockwise; pawn directions are unchanged. Clears castling rights and en passant. Unplayable if it would leave your king in check. |
| STG-L02 | Grim Reaper | Choose an empty square: a neutral Reaper appears (can't be captured or blocked). For 3 rounds, at the end of each round it moves up to 3 squares toward the nearest non-king piece (ties random) and destroys it on arrival. Kings are ignored. |
| STG-L03 | Labyrinth | 5 rounds: 12 random empty squares (none adjacent to either king) become Walls. |

### A2. TRAP (34) — face-down ambushes

**Common (14)**

| ID | Name | Rules |
|---|---|---|
| TRP-C01 | Snare | Set on an empty square. Intruder is Frozen 2. |
| TRP-C02 | Pitfall | Set on an empty square. An enemy pawn landing there is destroyed. |
| TRP-C03 | Spring Trap | Set on an empty square. Intruder returns to the square it came from (its move is wasted). |
| TRP-C04 | False Floor | Set on an empty square. Intruder is pushed 2 squares toward its own back rank (as far as possible). |
| TRP-C05 | Booby Trap | Attach to one of your pawns. If it is captured, the capturing piece is Frozen 2. |
| TRP-C06 | Sticky Bomb | Attach to one of your pieces. If it is captured, all enemy pieces adjacent to that square are Frozen 1. |
| TRP-C07 | Alarm Bell | Set on an empty square. When triggered, you see the enemy's hand until the end of your next turn. |
| TRP-C08 | Horse Trap | Set on an empty square. An enemy knight landing there is Frozen 3. |
| TRP-C09 | Switcheroo | Set on an empty square. When triggered, swap the intruder with one of your pawns (your choice). |
| TRP-C10 | Static Shock | Set on an empty square. Intruder is Disarmed for its next turn. |
| TRP-C11 | Whistle | Set (no square). The next time an enemy piece captures one of your pieces, you may move one pawn 1 square forward (free). |
| TRP-C12 | Gag Trap | Set on an empty square. Intruder's owner is Silenced for 1 turn. |
| TRP-C13 | Butterfingers | Set on an empty square. The enemy's oldest held card is Locked for 3 turns. |
| TRP-C14 | Trip Rope | Set on an empty square. Intruder is Frozen 1 and Marked. |

**Rare (12)**

| ID | Name | Rules |
|---|---|---|
| TRP-R01 | Shrapnel Mine | Set on an empty square. Enemy pawns adjacent to the intruder are destroyed; the intruder is Frozen 2. |
| TRP-R02 | Poison Dart | Attach to one of your pieces. If it is captured, the capturing piece becomes Doomed(3). |
| TRP-R03 | Lost Compass | Set on an empty square. Intruder teleports to a random empty square on its owner's first two ranks. |
| TRP-R04 | Hunter's Pit | Set on an empty square; secretly choose Knight or Bishop. The first enemy piece of that type to land there is destroyed. |
| TRP-R05 | Rook Cage | Set on an empty square. An enemy rook landing there is Frozen 4 and Marked. |
| TRP-R06 | Pickpocket Trap | Set on an empty square. The intruder's owner discards a random held card. |
| TRP-R07 | Bear Trap | Set on an empty square. Intruder is Frozen 2 and you take an immediate extra move. |
| TRP-R08 | Cave-In | Set on an empty square. The 8 surrounding squares become Rubble for 3 turns; the intruder is Frozen 1. |
| TRP-R09 | Shockburst | Attach to one of your pieces. If it is captured, all adjacent pieces are pushed 1 square away from that square (where possible). |
| TRP-R10 | Parting Gift | Attach to one of your pieces. If it is captured, spawn a pawn on an empty square of your 2nd rank. |
| TRP-R11 | Compulsion | Set on an empty square. The enemy's next move must be made by the intruder (if it has a legal move). |
| TRP-R12 | Scarecrow | Set on an empty square. The intruder and all adjacent enemy pieces are pushed 1 square toward their back rank. |

**Epic (6)**

| ID | Name | Rules |
|---|---|---|
| TRP-E01 | Landmine | Set on an empty square. The first enemy piece to land there is destroyed. |
| TRP-E02 | Turncoat | Set on an empty square. The first enemy non-queen piece to land there is Controlled by you for 4 turns. |
| TRP-E03 | Domino Blast | Set on an empty square. Enemy pawns and knights within 2 squares of it are destroyed; other enemy pieces within 2 squares are Frozen 2. |
| TRP-E04 | Trojan Pawn | Attach to one of your pawns. If it is captured, the capturing piece is destroyed too. |
| TRP-E05 | Time Bomb | Set on an empty square. Intruder gets Fuse(3), visible to both. At the end of its owner's third turn it explodes, destroying itself and every adjacent non-king piece (both colors). |
| TRP-E06 | Oubliette | Set on an empty square. The first enemy piece to land there is Banished for 4 turns, then returns to a random empty square on its owner's first two ranks. |

**Legendary (2)**

| ID | Name | Rules |
|---|---|---|
| TRP-L01 | Divine Retribution | Set (no square). The first time an enemy non-king piece captures one of your non-pawn pieces, the capture is reversed (your piece stays) and the capturing piece is destroyed. |
| TRP-L02 | No Man's Land | Set (no square). 5 mines are secretly placed on random empty squares in the enemy half. Each destroys the first enemy non-king piece that lands on it, then is spent. Lasts 12 turns. Only you can see the mines. |

### A3. ATTACK (37) — direct action against the enemy

**Common (14)**

| ID | Name | Rules |
|---|---|---|
| ATK-C01 | Shove | Push an enemy piece 1 square in any direction onto an empty square. |
| ATK-C02 | Stun | Freeze an enemy piece for 1 turn. |
| ATK-C03 | Disarm | An enemy piece can't capture for 2 turns. |
| ATK-C04 | Shackle | An enemy slider is Slowed for 3 turns. |
| ATK-C05 | Cull the Weak | Destroy an enemy pawn that has not moved yet. |
| ATK-C06 | Rust | The enemy can no longer castle for the rest of the game. |
| ATK-C07 | Provoke | Choose an enemy piece: on the enemy's next turn, if it can capture, they must capture with it. |
| ATK-C08 | Pawn Punt | Move an enemy pawn back 1 square onto an empty square (not behind its starting rank). |
| ATK-C09 | Hobble | An enemy piece can't move toward its own back rank for 3 turns. |
| ATK-C10 | Static Jam | The enemy is Jammed(Effect) for 2 turns. |
| ATK-C11 | Tag | Mark an enemy piece for 6 turns. |
| ATK-C12 | Sweep | Reveal one random enemy face-down card to you (it stays set). Unplayable if they have none. |
| ATK-C13 | Lasso | Pick one of your pieces and an enemy piece on the same line with only empty squares between; pull the enemy 1 square toward yours. |
| ATK-C14 | Needle Prick | An enemy pawn can't move forward for 2 turns. |

**Rare (12)**

| ID | Name | Rules |
|---|---|---|
| ATK-R01 | Assassinate | Destroy an enemy knight or bishop that no enemy piece defends. |
| ATK-R02 | Snipe | One of your sliders captures an enemy piece through exactly one blocking piece (the blocker is untouched). This capture is your move for the turn. |
| ATK-R03 | Poison Touch | Doomed(4) on an enemy piece. |
| ATK-R04 | Banish | Remove an enemy knight, bishop or rook for 3 turns; it returns to its square (or the nearest empty one). |
| ATK-R05 | Charm | Take control of an enemy pawn for 2 turns. |
| ATK-R06 | Gale Force | Push every enemy piece on a chosen rank 1 square toward their back rank (where the square is empty). |
| ATK-R07 | Chain Lightning | Freeze an enemy piece for 2 turns; enemy pieces adjacent to it are Frozen 1. |
| ATK-R08 | Hunter's Mark | Mark an enemy piece for 5 turns; if you capture it while Marked, you get an immediate extra move. |
| ATK-R09 | Scramble | Randomly shuffle up to 4 enemy non-king pieces on one chosen rank among their own squares. |
| ATK-R10 | Purge | Remove all statuses and zones created by enemy cards inside an area 3×3. |
| ATK-R11 | Concussion | Freeze two adjacent enemy pieces for 1 turn. |
| ATK-R12 | Pincer | Destroy an enemy non-queen piece that has two of your pieces on opposite sides (orthogonal or diagonal). |

**Epic (8)**

| ID | Name | Rules |
|---|---|---|
| ATK-E01 | Meteor Strike | Area 3×3, Telegraphed. At the start of your next turn every non-king piece inside (both colors) is destroyed. |
| ATK-E02 | Execution | Destroy an enemy piece that is Frozen or Marked. |
| ATK-E03 | Possession | Take control of an enemy non-queen piece for 2 turns. |
| ATK-E04 | Return to Sender | Send an enemy piece to its starting square (or the nearest empty one on its first two ranks); it is Frozen 2. |
| ATK-E05 | Scorched Vanguard | Destroy the two most advanced enemy pawns. |
| ATK-E06 | Thunderclap | Choose a rank or file: enemy pawns on it are destroyed; other enemy non-queen pieces on it are Frozen 2. |
| ATK-E07 | Gravity Crush | Destroy an enemy piece that has not moved during the enemy's last 3 turns. |
| ATK-E08 | Shockwave | Choose one of your pieces: push each adjacent enemy piece 2 squares directly away; a piece that can't complete the push (blocked or edge) is destroyed. |

**Legendary (3)**

| ID | Name | Rules |
|---|---|---|
| ATK-L01 | Divine Smite | Destroy any enemy piece; the enemy is Silenced for 2 turns. |
| ATK-L02 | Orbital Lance | Choose a file: destroy every non-king piece on it (both colors). |
| ATK-L03 | Coup d'État | Swap the enemy king with any other enemy piece of your choice. The enemy loses castling rights. |

### A4. EFFECT (58) — buffs, utility, card economy

**Common (28)**

| ID | Name | Rules |
|---|---|---|
| EFF-C01 | Buckler | Shield one of your pieces for 2 turns. |
| EFF-C02 | Quick Step | One of your pieces moves twice this turn; the second move can't capture. |
| EFF-C03 | Fortune Cookie | Roll the wheel now using Common/Rare-only odds. |
| EFF-C04 | Peek | See the enemy's hand until the end of this turn. |
| EFF-C05 | Sidestep | Free: move one of your non-king pieces to an adjacent empty square. |
| EFF-C06 | Double Time | An unmoved pawn may advance up to 3 squares this turn. |
| EFF-C07 | Backpedal | Free: one of your pawns steps back 1 square (not behind its starting rank). |
| EFF-C08 | Leapfrog | One of your pieces may move through other pieces this turn (Ghost for one move). |
| EFF-C09 | Hop Skip | One of your bishops moves like a knight this turn. |
| EFF-C10 | Pirouette | One of your rooks moves like a bishop this turn. |
| EFF-C11 | King's Stride | Your king may move up to 2 squares this turn (never through or into check). |
| EFF-C12 | Double Hand | You may play one additional card this turn. |
| EFF-C13 | Lucky Charm | Your next 2 wheel spins double the Rare weight. |
| EFF-C14 | Foresight | On your next spin you may reroll the result once (keep the new result). |
| EFF-C15 | Clean Slate | Remove all negative statuses from one of your pieces. |
| EFF-C16 | Recruit | Return a captured pawn of yours to an empty square on your 2nd rank. |
| EFF-C17 | Tag Team | Free: swap two of your non-king pieces on the same rank. |
| EFF-C18 | Phalanx | 2 turns: your pawns adjacent to another of your pawns can't be captured by pawns. |
| EFF-C19 | Brawler | One of your pawns may capture straight forward this turn. |
| EFF-C20 | Sidewinder | One of your pawns may move 1 square sideways this turn. |
| EFF-C21 | Swap Meet | Discard a held card and draw one of the same rarity (not a duplicate). |
| EFF-C22 | Take Back | Free: return your last-moved piece to its previous square if it is empty and that move wasn't a capture. |
| EFF-C23 | Looter | Your next capture within 4 turns gives you a free Common card. |
| EFF-C24 | Bandolier | Gain a 4th item slot for 6 turns. |
| EFF-C25 | Bargain Bin | Discard a held card: your next spin is Rare or better. |
| EFF-C26 | Cloak | One of your pieces can't be targeted by Attack cards for 2 turns. |
| EFF-C27 | Resolve | One of your pieces is immune to new negative statuses for 3 turns. |
| EFF-C28 | Escort | Free: a pawn and an adjacent friendly piece both step 1 square forward. |

**Rare (18)**

| ID | Name | Rules |
|---|---|---|
| EFF-R01 | Bulwark | Shield up to 3 of your pieces for 2 turns. |
| EFF-R02 | Overdrive | One of your pieces is Hasted for 3 turns. |
| EFF-R03 | Field Promotion | Promote one of your pawns on rank 5 or beyond to a knight or bishop. |
| EFF-R04 | Phase Shift | One of your pieces is Ghost for 3 turns. |
| EFF-R05 | Soulbound | Link two of your pieces for 5 turns: when one is captured, you immediately take a free move. |
| EFF-R06 | Heist | Steal a random card from the enemy's hand into a free slot (they learn which card was taken). |
| EFF-R07 | Windfall | Roll the wheel twice now. |
| EFF-R08 | Mirror Image | Place a Decoy pawn on an empty square in your half; it vanishes after 5 turns or when captured. |
| EFF-R09 | Escape Hatch | Free: your king swaps places with one of your pieces within 2 squares; the result can't be check. |
| EFF-R10 | Conscription | Spawn up to 2 pawns on empty squares of your 2nd rank; each is Frozen 1. |
| EFF-R11 | Squire | One of your pawns becomes a knight for 3 turns, then reverts. |
| EFF-R12 | Sentinel | 4 turns: an enemy piece that moves adjacent to your chosen piece becomes Frozen 1. |
| EFF-R13 | Double Move | Make two moves this turn; the second can't capture or give check. |
| EFF-R14 | Keepsake | Choose a held card: it can't be discarded, stolen or Locked until it is played. |
| EFF-R15 | Blink | Free: teleport one of your non-king pieces to any empty square within 3 squares. |
| EFF-R16 | Pawn Storm | Free: every one of your pawns that can move 1 square forward without capturing does so. |
| EFF-R17 | Safety Net | The next non-king piece of yours captured within 6 turns returns to a random empty square on your back rank. |
| EFF-R18 | Mimicry | One of your pieces gains the movement of an adjacent enemy piece for 2 turns. |

**Epic (9)**

| ID | Name | Rules |
|---|---|---|
| EFF-E01 | Ironclad | 4 turns: a chosen piece can only be captured by pieces of equal or greater value. |
| EFF-E02 | Steel Wall | Shield all your pawns for 3 turns. |
| EFF-E03 | Cavalry Charge | All your knights are Hasted for 2 turns. |
| EFF-E04 | Ethereal Legion | All your pieces are Ghost for 2 turns. |
| EFF-E05 | Time Stop | Take an extra turn immediately after this one (cards allowed). |
| EFF-E06 | Mass Promotion | Promote up to 2 of your pawns on rank 6 or beyond to knights or bishops. |
| EFF-E07 | All-Seeing Eye | 3 turns: you see the enemy's hand and the identity of their face-down cards. |
| EFF-E08 | Royal Swap | Free: swap your king with any of your non-pawn pieces; the result can't be check. |
| EFF-E09 | Standard Bearer | Choose a piece: for 4 turns your pieces adjacent to it are Shielded. |

**Legendary (3)**

| ID | Name | Rules |
|---|---|---|
| EFF-L01 | Time Rewind | Undo the last full round: restore board, zones and statuses to before the enemy's last turn and your last turn. Hands and played cards stay as they are. Can't rewind past a Realm. |
| EFF-L02 | Warrior King | 3 turns: your king also moves like a queen (never into check). |
| EFF-L03 | Grand Mobilization | Spawn up to 3 pieces (knights or bishops, at most 1 rook) on empty squares in your first 3 ranks; each is Frozen 1. |

### A5. COUNTER (22) — set face-down, fire automatically when the enemy plays a matching card

"Cancel" means the played card is spent with no effect (§8.5). The ladder: Common counters answer **Rare** cards, Rare counters answer **Epic**, Epic counters answer **Legendary**, the Legendary counter answers anything.

**Common (12)**

| ID | Name | Rules |
|---|---|---|
| CTR-C01 | Counter | Set. Cancels a Rare Attack card that targets your pieces. *(anchor card, §8.6)* |
| CTR-C02 | Nullify | Set. Cancels a Rare Stage card. |
| CTR-C03 | Hush | Set. Cancels a Rare Effect card. |
| CTR-C04 | Interrupt | Set. Cancels a Rare Ritual card. |
| CTR-C05 | Seal | Set. Cancels a Rare Realm card. |
| CTR-C06 | Ward | Set. Cancels a Rare Chaos card. |
| CTR-C07 | Defuse | Set. When a Rare Trap triggers on your piece, negate it and destroy the trap (it is revealed). |
| CTR-C08 | Bait & Switch | Set. The first enemy Counter that fires against one of your Rare cards is cancelled, and your Rare card resolves. |
| CTR-C09 | Parry | Set. Cancels a Rare Attack card that targets your pieces; the targeted piece may take a free 1-square step. |
| CTR-C10 | Rope-a-Dope | Set. Cancels a Rare Attack card that targets your pieces; the targeted piece is Shielded for 2 turns. |
| CTR-C11 | Bluff | Set. Does nothing, but the enemy can't tell. When it expires (5 turns) you get a free Common card. |
| CTR-C12 | Salvage | Set. Cancels a Rare Attack or Stage card; you also get a free Common card. |

**Rare (6)**

| ID | Name | Rules |
|---|---|---|
| CTR-R01 | Greater Counter | Set. Cancels an Epic Attack card that targets your pieces. |
| CTR-R02 | Mirror Ward | Set. Reflects an Epic Attack card back at the enemy; targets are chosen randomly among valid enemy targets. |
| CTR-R03 | Dispel Field | Set. Cancels an Epic Stage card. |
| CTR-R04 | Seal of Silence | Set. Cancels an Epic Effect or Ritual card. |
| CTR-R05 | Trapbreaker | Set. When an Epic Trap triggers on your piece, negate it and destroy the trap. |
| CTR-R06 | Realmbreaker | Set. Cancels an Epic Realm or Chaos card. |

**Epic (3)**

| ID | Name | Rules |
|---|---|---|
| CTR-E01 | Divine Intervention | Set. Cancels a Legendary Attack or Effect card, or negates a Legendary Trap trigger on your piece. |
| CTR-E02 | Reality Anchor | Set. Cancels a Legendary Stage, Realm or Chaos card. |
| CTR-E03 | Sacrificial Ward | Set. Cancels any Legendary card; discard the rest of your hand. |

**Legendary (1)**

| ID | Name | Rules |
|---|---|---|
| CTR-L01 | Stolen Fate | Set. Cancels any card (any rarity); you play its effect immediately, choosing targets as if you had played it. If it can't be played legally for you, it is simply cancelled. |

### A6. RITUAL (21) — pay a price for power

Sacrifice costs are paid when the card is played and are never refunded, even if the card is countered or fizzles (§7.6).

**Common (6)**

| ID | Name | Rules |
|---|---|---|
| RIT-C01 | Pawn Offering | Sacrifice a pawn: Shield another of your pieces for 3 turns. |
| RIT-C02 | Blood for Cards | Sacrifice a pawn: roll the wheel now. |
| RIT-C03 | Pact of Speed | Discard another held card: take an extra non-capturing move this turn. |
| RIT-C04 | Kamikaze Pawn | Choose one of your pawns and an adjacent enemy pawn: both are destroyed. |
| RIT-C05 | Tithe | Sacrifice a pawn: the enemy discards their lowest-rarity held card (random among ties). |
| RIT-C06 | Sacrificial Swap | Sacrifice a pawn: swap the squares of any two of your other non-king pieces. |

**Rare (6)**

| ID | Name | Rules |
|---|---|---|
| RIT-R01 | Reanimate | Sacrifice a pawn: revive your most recently captured knight or bishop on an empty square in your first 2 ranks. |
| RIT-R02 | Dark Pact | Sacrifice a non-pawn piece: destroy an enemy piece of equal or lower value (pawn 1, knight/bishop 3, rook 5, queen 9). |
| RIT-R03 | Pawn Bomb | Sacrifice a pawn on rank 5 or beyond: destroy all enemy pawns adjacent to it. |
| RIT-R04 | Conversion Ritual | Sacrifice a pawn: take permanent control of an enemy pawn. |
| RIT-R05 | Rite of Passage | Sacrifice a pawn: another of your pawns on rank 4 or beyond is promoted to a knight or bishop at once. |
| RIT-R06 | Ritual of Haste | Sacrifice a pawn: your knights are Hasted for 4 turns. |

**Epic (6)**

| ID | Name | Rules |
|---|---|---|
| RIT-E01 | Hercules | Sacrifice a pawn. Within 2 turns, activate this card (free): another of your pawns becomes a Queen for 5 turns, then reverts to a pawn. If not activated in time it fizzles. *(anchor card, §8.6)* |
| RIT-E02 | Phoenix Rite | Sacrifice a knight and a bishop: revive your captured queen on its starting square (or the nearest empty one on your first 2 ranks). |
| RIT-E03 | Bloodlust | Sacrifice a pawn: for 3 turns, after each of your captures you may make an extra non-capturing move. |
| RIT-E04 | Altar of Fate | Sacrifice any non-king piece: spin a special wheel (Epic 80%, Legendary 20%) and gain the card (full-hand rules). |
| RIT-E05 | Coronation Rite | Sacrifice two pawns: a third pawn of yours becomes a Queen permanently. |
| RIT-E06 | Scapegoat Rite | Sacrifice a pawn: for 5 turns, the first time an enemy piece would capture one of your non-pawn pieces, the capture is negated and the enemy's turn is spent (the capturing piece stays where it was). |

**Legendary (3)**

| ID | Name | Rules |
|---|---|---|
| RIT-L01 | Rite of Resurrection | Sacrifice your queen: revive all your other captured non-pawn pieces on empty squares in your first 3 ranks. |
| RIT-L02 | Faustian Bargain | Sacrifice a rook: refill your hand with Epic-or-better cards up to your slot count; the enemy sees their rarities. |
| RIT-L03 | Necromancy | Sacrifice a bishop or knight: for 6 turns, each enemy non-king piece you capture is revived as yours on an empty square of your back rank at the start of your next turn. |

### A7. REALM (11) — sub-boards and rule-worlds

Sub-board rules are in §7.7 (no kings, castling, en passant, promotion or cards; main board frozen; the card's player resumes their turn afterwards). "N of your turns" counts only the caster's turns inside the realm; the caster moves first and the opponent does not reply after the caster's last turn. There are no Common Realm cards.

**Rare (4)**

| ID | Name | Rules |
|---|---|---|
| RLM-R01 | Skirmish | Pick one of your knights, bishops or rooks; a random enemy piece of the same type is chosen (if none, a random enemy non-pawn piece). They duel on a blank 4×4 sub-board for 4 of your turns. A captured piece is destroyed; if nobody is captured, both return. |
| RLM-R02 | Pawn Brawl | 6×6 sub-board: 3 of your random pawns vs 3 of the enemy's random pawns for 5 of your turns. Survivors return. |
| RLM-R03 | Pocket Dimension | Remove one of your pieces from the board for 4 turns; it can't be captured meanwhile and returns to its square (or the nearest empty one). |
| RLM-R04 | Ceasefire | 2 rounds: no piece may capture (cards that destroy pieces still work). |

**Epic (4)**

| ID | Name | Rules |
|---|---|---|
| RLM-E01 | Cavalry Clash | 8×8 sub-board: all knights of both sides (max 2 each, random if more) fight for 6 of your turns. Survivors return. Unplayable if either side has no knight. |
| RLM-E02 | Underworld Duel | 8×8 sub-board: 3 random captured pieces from each side (kings excluded) fight for 6 of your turns. Survivors are **revived** onto the main board on empty squares of their owner's first 2 ranks. Unplayable unless each side has at least 2 captured pieces. |
| RLM-E03 | Gladiator Pit | 8×8 sub-board: one of your rooks or queens vs 2 random enemy minor pieces (knight/bishop) for 5 of your turns. Survivors return. Unplayable if the enemy has fewer than 2 minor pieces. |
| RLM-E04 | Great Divide | 3 rounds: a rift splits the board between files d and e; no piece except knights may cross it. |

**Legendary (3)**

| ID | Name | Rules |
|---|---|---|
| RLM-L01 | Ambush | A random enemy non-pawn non-king piece vs 3 of your random non-king pieces (at most 1 pawn) on a blank 8×8 sub-board. You have 7 turns. Survivors return to their original squares. *(anchor card, full spec §8.6)* |
| RLM-L02 | Chrono Bubble | For your next 3 turns you make two moves each turn; the second move can't capture. |
| RLM-L03 | Dragon's Lair | 8×8 sub-board: 4 random non-king pieces of yours (at most 1 pawn) vs a neutral Dragon (moves like a queen plus a knight; server AI: captures the most valuable piece it can, otherwise approaches the nearest). 8 of your turns. If the Dragon is slain, the slayer becomes a permanent Queen and you gain a free Epic card. Survivors return. |

### A8. CHAOS (32) — dice, gambles, wild randomness

All randomness uses the seeded server RNG (§7.1). Random effects follow the own-king guard in §4.4.

**Common (14)**

| ID | Name | Rules |
|---|---|---|
| CHS-C01 | Coin Flip | Choose one of your pieces: heads → it may make an extra non-capturing move this turn; tails → it is Frozen 1. |
| CHS-C02 | Lucky Dice | Roll a d4: one of your pawns advances up to that many squares (stops at the first obstacle; no captures). |
| CHS-C03 | Roulette Shove | Push a random enemy piece 1 square in a random direction (if it can move). |
| CHS-C04 | Wild Card | Play the effect of a random Common Stage, Attack or Effect card; you choose its targets (reroll up to 10 times if it can't be played). |
| CHS-C05 | Spin the Bottle | A random enemy piece is Frozen 1; a random piece of yours is Hasted this turn. |
| CHS-C06 | Scratch-Off | Draw a card: 60% Common, 30% Rare, 10% Epic (full-hand rules). |
| CHS-C07 | Gust of Wind | Choose a rank: each piece on it moves 1 square left or right at random, if that square is empty. |
| CHS-C08 | Butterfly Effect | One random pawn on each side advances 1 square, if able. |
| CHS-C09 | Shuffle Seats | Swap the squares of two random enemy pawns. |
| CHS-C10 | Gambler | Roll a d6: even → you may make an extra non-capturing move this turn; odd → you can't play cards next turn. |
| CHS-C11 | Lucky Pawn | Spawn a pawn on a random empty square in your first 3 ranks; 20% chance it is a knight instead. |
| CHS-C12 | Mood Swing | A random bishop or knight of yours becomes the other type for 2 turns. |
| CHS-C13 | Four-Leaf Clover | Your next 3 wheel spins reroll a Common result once. |
| CHS-C14 | Wobbly Board | All non-king pieces on d4, e4, d5 and e5 are Frozen 1. |

**Rare (10)**

| ID | Name | Rules |
|---|---|---|
| CHS-R01 | Mini Roulette | Spin a 6-segment wheel: Shield all your pawns for 2 turns / Freeze enemy rooks for 1 turn / a free Rare card / destroy a random enemy pawn / push the enemy queen 1 square / nothing. |
| CHS-R02 | Tornado | A tornado appears on a random square and moves 1 random square each round for 3 rounds; any non-king piece on its square is thrown 2 squares in a random direction. |
| CHS-R03 | Storm Roulette | Lightning strikes 3 random squares: non-king pieces on them are Frozen 2. |
| CHS-R04 | Russian Roulette | A random non-king piece on the board (either side) is destroyed. |
| CHS-R05 | Double or Nothing | Flip a coin: heads → the next card you play within 4 turns resolves twice; tails → it fizzles. |
| CHS-R06 | Hex Wheel | A random negative status (Frozen 2 / Disarmed 3 / Slowed 3 / Doomed(5)) is applied to a random enemy non-king piece. |
| CHS-R07 | Chess960 Shuffle | Randomly rearrange your back-rank non-king pieces (you lose castling rights; the result can't leave your king in check). |
| CHS-R08 | Gambler's Ruin | Discard a held card: 50% draw an Epic, 50% nothing. |
| CHS-R09 | Poltergeist | 3 rounds: after each enemy turn, a random enemy non-king piece moves 1 square in a random direction, if able. |
| CHS-R10 | Sinkhole Storm | 4 rounds: at the start of each round a random empty square becomes a Hole for 2 rounds. |

**Epic (6)**

| ID | Name | Rules |
|---|---|---|
| CHS-E01 | Pandemonium | 3 rounds: at the end of each round two random non-king pieces swap squares (any colors; rerolled if it would leave either king in check). |
| CHS-E02 | Wild Magic | Play a random Rare or Epic Stage, Attack, Effect or Ritual card with random valid targets; if it can't resolve, reroll (up to 10 times). |
| CHS-E03 | Dice of Destiny | Roll 2d6: 2–4 destroy one of your random pawns; 5–8 Shield all your pieces for 1 turn; 9–10 Freeze all enemy non-king pieces on a random rank for 2 turns; 11–12 destroy a random enemy non-king, non-pawn piece. |
| CHS-E04 | Allegiance Flip | Choose a piece type (not king, queen or pawn): for 4 turns all pieces of that type switch owners, staying on their squares. Unplayable if it would leave your king in check. |
| CHS-E05 | Deck of Many Things | Three face-down cards appear (each 60% Rare, 30% Epic, 10% Legendary); choose one blind and gain it (full-hand rules). |
| CHS-E06 | Starfall | 3 rounds: at the end of each round a meteor hits a random square: a pawn there is destroyed; other non-king pieces there are Frozen 1. |

**Legendary (2)**

| ID | Name | Rules |
|---|---|---|
| CHS-L01 | Big Bang | Shuffle all non-king, non-pawn pieces on the board (both colors) randomly among the squares they occupy (rerolled up to 25 times so that neither king ends in check). |
| CHS-L02 | Wheel of Gods | Spin a 12-segment mega wheel. **6 boons:** Crown (spawn a Queen on a random empty square of your first 3 ranks), Smite (destroy a random enemy non-king piece), Bounty (refill your hand with Epics), Time (take an extra turn), Aegis (Shield all your pieces for 3 turns), Mutiny (control a random enemy non-queen piece for 3 turns). **4 banes:** Plague (lose 2 random pawns), Amnesia (discard your hand), Reshuffle (Chess960 Shuffle on yourself), Tribute (the enemy gets a free Rare card). **2 wild:** Calm (nothing), Echo (spin again). |


### A9. MYTHIC (3) — added in M9 at Ulo's request (No Limits in M10)

Mythic is a fifth rarity above Legendary: about one pull per player every 15 games (a tiny wheel
weight per mode, calibrated with the simulator; see DECISIONS M9). Mythics come only from the
regular wheel, can't be Countered, and can be turned off in the lobby ("Mythic cards"). Each
summons a unique piece on the centre of your third rank (the rank in front of your starting
pawns): you choose d3 or e3 (d6 or e6 for Black); if both are taken, the nearest empty squares
are offered instead.

**Mythic (3)**

| ID | Name | Rules |
|---|---|---|
| EFF-M01 | Parry Terry | Summon Parry Terry on the centre of your third rank. He moves like a mini queen: up to 2 squares in any straight or diagonal line. **Parry:** on every other enemy turn (starting with the next one) his parry is up for that turn. The first enemy attack on him that turn is parried: a piece that captures him is destroyed instead (a Shielded or Warded attacker is only stopped; a king can't capture him then), and an enemy Attack card or Stage effect does nothing to him. One parry per turn. |
| EFF-M02 | Bounce Back | Summon Bounce Back on the centre of your third rank. He moves 1 square forward, left or right (and captures the same way). **Ward:** while he stands, your two most valuable pieces besides him and your king are Warded: enemy pieces can't capture them and enemy cards don't affect them. **Bounce:** on every other enemy turn (starting with the next one) nothing of the enemy's can capture or affect him. |
| EFF-M03 | No Limits | Summon No Limits on the centre of your third rank. Its move is a dash of up to 7 steps, each 1 square forward, back, left or right onto an empty square, never back over its own trail. It captures only diagonally, and only with its first step or its seventh. Your opponent sees the whole dash at once, replayed in Overdrive. **Heat:** each turn you dash with it adds 1, each turn of yours without a dash takes 1 off. Dash with it at 3 heat and it goes haywire: your opponent controls it for their next 2 turns. |

No Limits (M10) is a nod Ulo asked for to a certain anime cyberpunk's time-slowing implant; the
game names nothing from it (the effect is "Overdrive", the drawback "haywire"). Rules details:
a dash is one move; the squares it only runs across trigger nothing (traps, zones and terrain
act on the square it stops on; walls and fire stop a step, holes can be crossed but not stopped
on). Strikes: on the first step (the dash may stop there or run on) and on the seventh (exactly
six quiet steps, then the strike); a dash may do both. It gives check only from a diagonal
neighbour. Slowed, a Quagmire or a realm limit it to one step. A ready Parry Terry can be struck
only by a one-step dash.
---

## Appendix B — Implementation order inside M5 (suggested)

Start each wave with its **simplest cards that exercise a new primitive**, then widen:
1. **5a Effect + Stage:** Buckler → Quick Step → Sidestep → Mud Patch → Rubble → Twin Portals → Wildfire → Fog of War → Time Stop → Time Rewind. (Covers status, free actions, zones, hazards-lite, view redaction, extra turn, snapshots.)
2. **5b Trap + Counter:** Snare → Pitfall → Booby Trap → Whistle → Landmine → Oubliette → No Man's Land; then the full Counter ladder and Bait & Switch, Mirror Ward, Stolen Fate last.
3. **5c Attack + Ritual:** Shove → Stun → Assassinate → Snipe → Charm/Possession (controller swap) → Meteor Strike (telegraph) → Divine Smite; Rituals reuse the sacrifice cost helper; Hercules is already done from M4.
4. **5d Realm + Chaos:** Skirmish → Pawn Brawl → Cavalry Clash → Underworld Duel → Gladiator Pit → Chrono Bubble → Dragon's Lair (hazard AI) → the Chaos set; Wild Card, Wild Magic and Wheel of Gods last because they depend on `autoPick`.

## Appendix C — Questions parked for Ulo (non-blocking; defaults already chosen)

1. "Every two turns": own turns (default) vs. every two plies of the match? (`wheelEvery`)
2. Redraw: fills all 3 slots (default) vs. replaces only the cards you hold?
3. Counter scope: one tier above its own (default) vs. exactly Rare for the Common one only?
4. Class names and the 8-class split: keep, merge (e.g. fold Ritual into Effect), or rename?
5. Should the opponent see the rarity of your wheel result (default) or nothing?
6. Is a Last Chance rescue (saving yourself from mate with a card) a feature you want (default) or should mate always be final?

