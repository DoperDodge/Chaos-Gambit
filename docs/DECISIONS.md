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
| 20  | Card art         | Procedural frame + class glyph + icon + seeded gradient                                                              | `artSeed`                           |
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
- **Slow suites are split out** (`*.slow.test.ts`, `npm run test:slow`): depth-4 perft on all
  six positions, the 10 000-game differential fuzz and big bot fuzzes take minutes, so
  `npm test` stays fast. Both are run before each milestone commit.
