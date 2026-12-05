# Chaos Gambit

Chess, but each player carries up to three cards that bend the rules. A wheel hands cards out;
cards set traps, reshape the board, open sub-boards, sacrifice pieces for power and sometimes
backfire. The king, mate and tactics still decide the game.

Plays in the browser on iPad, phone and desktop. Two players per game, online (lobby code or
share link) or pass-and-play on one device, or you against the bot (six levels, Beginner to
Grandmaster; it thinks on your device and only sees what a human opponent would).

- New to it? **How to play** on the home screen explains it in 60 seconds.
- **Codex**: all 253 cards by class and rarity; every card has an animation preview
  (`/codex/<card id>`, e.g. `/codex/TRP-C01`).
- Modes: **Normal**, **Chaos** (four cards, the wheel spins every turn, Legendaries are more
  common), **Blitz** (two cards, a new card every turn, 30 seconds a move) and **Pure** (plain
  chess). Two ultra-rare **Mythic** cards (about one pull in 15 games) can be switched off per game.
- Design spec: [`Plan.md`](Plan.md) · decisions where the spec was open:
  [`docs/DECISIONS.md`](docs/DECISIONS.md) · milestone log: [`docs/PROGRESS.md`](docs/PROGRESS.md)
  · notes for AI-assisted development: [`CLAUDE.md`](CLAUDE.md)

## Run it locally

Requires **Node 22** (`.nvmrc`). Works the same on Windows, macOS and Linux.

```bash
npm ci
npm run dev        # server on :3000 + Vite on http://localhost:5173 (proxies /ws)
```

Open http://localhost:5173. To play yourself online, open a second browser profile (or a phone
on the same network: Vite prints a `Network:` URL) and join with the lobby code.

| Command                                | What it does                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------ |
| `npm test`                             | fast test suite (engine perft, differential fuzz sample, rules, cards, server) |
| `npm run test:slow`                    | 10 000-game differential fuzz vs chess.js, deep perft, long bot fuzz           |
| `npm run e2e`                          | Playwright: viewport-matrix screenshots, online two-device games, animations   |
| `npm run build`                        | production build (`client/dist`, `server/dist`)                                |
| `npm start`                            | run the production server on `$PORT` (default 3000), serving the built client  |
| `npm run lint` / `npm run typecheck`   | static checks                                                                  |
| `npm run sim -- --games 5000 --seed 1` | bot balance simulation → `reports/balance.md`                                  |
| `npm run gen:card-tests`               | regenerate the per-card smoke tests after adding cards                         |
| `npm run gen:icons`                    | regenerate the app icons in `client/public/icons` (pixel art drawn in code)    |
| `npx tsx tools/pixel-sheet.ts <dir>`   | contact sheets of every sprite and card for a visual review                    |

## Deploy to Railway

The repo ships a multi-stage `Dockerfile` and a `railway.json` (Dockerfile builder, health
check on `/health`, restart on failure, one replica). There is no database, volume or required
environment variable: one service is the whole game.

1. **Push this repository to GitHub** (any branch; `main` is the usual choice).
2. In Railway (any plan, including the trial): **New Project → Deploy from GitHub repo**. If
   the repository is not listed, use **Configure GitHub App** to give Railway access to it,
   then pick it. Railway reads `railway.json` and builds the `Dockerfile` — leave the build and
   start commands empty. The first build takes about two minutes.
3. Open the service → **Settings → Networking → Generate Domain** to get an HTTPS URL. The
   server listens on Railway's `$PORT`. If Railway asks for a target port, use the one in the
   deploy log line `listening on http://0.0.0.0:<port>` (usually 8080). The page, the
   WebSocket (`/ws`) and `/health` share that one origin, so there is nothing to configure for
   CORS or WebSocket URLs (the client uses `wss:` on HTTPS).
4. Wait for the deployment to turn **Active** (Railway calls `/health` until it answers). Check
   it yourself: `https://<your-domain>/health` returns
   `{"ok":true,"name":"CHAOS GAMBIT","commit":"<short sha>",...}` — `commit` tells you which
   commit is live.
5. Open the URL on two devices: **Create lobby** on one, then share the link (or type the
   five-character code under **Join** on the other), both tap **I'm ready**, host taps **Start game**.

Keep it that way:

- **One replica.** Games live in memory on one instance; two replicas would split lobbies.
- **Leave sleeping off** (Settings → Deploy, called _Serverless_ or _App Sleeping_ depending on
  the Railway version). A sleeping service drops games in progress.
- **Updating:** every push to the connected branch (Settings → Source) builds and deploys a new
  version. A redeploy or restart drops games in progress (there is no persistence in v1):
  clients notice, reconnect automatically and say so if their game is gone. Deploy between
  games.

Optional environment variables (none are needed on Railway):

| Variable      | Default                                 | Meaning                              |
| ------------- | --------------------------------------- | ------------------------------------ |
| `PORT`        | `3000`                                  | Port to listen on (Railway sets it). |
| `HOST`        | `0.0.0.0`                               | Bind address.                        |
| `CLIENT_DIST` | `client/dist` next to the server bundle | Where the built client lives.        |

### Troubleshooting

| Symptom                                   | What to check                                                                                                                       |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Deploy fails at the health check          | Deploy logs: the server must print `listening on http://0.0.0.0:<port>`. Don't set `PORT` yourself, or set the domain's port to it. |
| "Application failed to respond"           | The domain's target port differs from the port in the log line above. Edit it under Settings → Networking.                          |
| Build fails during `npm ci`               | A registry hiccup: **Redeploy**. The lockfile pins every package, so a retry builds the same thing.                                 |
| Players see "That lobby does not exist"   | The service restarted or redeployed since the lobby was made (games are in memory). Create a new lobby.                             |
| Old version still showing after an update | Compare `/health` → `commit` with GitHub. The page itself is never cached; reload once.                                             |
| Two players can't find each other's lobby | More than one replica is running. Set replicas to 1.                                                                                |

### Build and run the image yourself

```bash
docker build -t chaos-gambit .
docker run --rm -p 3000:3000 chaos-gambit
# open http://localhost:3000  (health: http://localhost:3000/health)
```

## Install it like an app

Chaos Gambit is a web app with a manifest and icons, so it can live on a home screen and open
full-screen without browser bars:

- **iPad / iPhone (Safari):** Share → **Add to Home Screen**.
- **Android (Chrome):** menu → **Install app** (or **Add to Home screen**).
- **Desktop Chrome / Edge:** the install icon at the right of the address bar.

It is still the online game: it needs a connection, and updates arrive with the next launch.

## Project layout

```
shared/   pure game engine, cards, protocol (TypeScript, imported by both sides)
server/   Express (+ static client, /health) and the WebSocket game server
client/   React + Vite app (public/ holds the manifest and icons)
tools/    bot simulator, card test generator, icon and sprite-sheet tools
e2e/      Playwright specs and screenshots
docs/     decisions and progress
```

## Credits

See the in-game **Credits** screen. Pieces were drawn for this project as SVG, card art and the
app icon are pixel art drawn in code and sound effects are synthesized in the browser, so there
are no third-party art or audio assets.
