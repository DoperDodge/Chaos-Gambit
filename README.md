# Chaos Gambit

Chess, but each player carries up to three cards that bend the rules. A wheel hands cards out;
cards set traps, reshape the board, open sub-boards, sacrifice pieces for power and sometimes
backfire. The king, mate and tactics still decide the game.

Plays in the browser on iPad, phone and desktop. Two players per game, online (lobby code or
share link) or pass-and-play on one device.

- Design spec: [`Plan.md`](Plan.md)
- Decisions taken where the spec was open: [`docs/DECISIONS.md`](docs/DECISIONS.md)
- Milestone log: [`docs/PROGRESS.md`](docs/PROGRESS.md)
- Notes for AI-assisted development: [`CLAUDE.md`](CLAUDE.md)

## Run it locally

Requires **Node 22** (`.nvmrc`).

```bash
npm ci
npm run dev        # server on :3000 + Vite on http://localhost:5173 (proxies /ws)
```

Open http://localhost:5173. To play yourself online, open a second browser profile (or a phone
on the same network: Vite prints a `Network:` URL) and join with the lobby code.

| Command                                | What it does                                                                        |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| `npm test`                             | fast test suite (engine perft, differential fuzz sample, rules, server integration) |
| `npm run test:slow`                    | 10 000-game differential fuzz vs chess.js, deep perft, long bot fuzz                |
| `npm run e2e`                          | Playwright: viewport-matrix screenshots, online two-device game                     |
| `npm run build`                        | production build (`client/dist`, `server/dist`)                                     |
| `npm start`                            | run the production server on `$PORT` (default 3000), serving the built client       |
| `npm run lint` / `npm run typecheck`   | static checks                                                                       |
| `npm run sim -- --games 5000 --seed 1` | bot balance simulation → `reports/balance.md`                                       |

## Deploy to Railway

The repo ships a multi-stage `Dockerfile` and a `railway.json` (Dockerfile builder, health
check on `/health`, restart on failure, one replica). Games live in memory on a single
instance, so keep **one replica**.

1. Push this repository to GitHub.
2. In Railway: **New Project → Deploy from GitHub repo** and pick the repository. Railway
   detects `railway.json` and builds with the `Dockerfile` — no build/start commands needed.
3. Under the service's **Settings → Networking**, click **Generate Domain** (HTTPS). The server
   listens on Railway's `$PORT`; HTTP, the SPA and the WebSocket (`/ws`) share that one origin,
   so there is nothing to configure for CORS or WebSocket URLs (the client uses `wss:` on HTTPS).
4. Wait for the deployment to turn healthy (`GET /health` returns `{"ok":true,...}`), then open
   the generated URL on two devices and play.

Optional environment variables:

| Variable      | Default                                 | Meaning                              |
| ------------- | --------------------------------------- | ------------------------------------ |
| `PORT`        | `3000`                                  | Port to listen on (Railway sets it). |
| `HOST`        | `0.0.0.0`                               | Bind address.                        |
| `CLIENT_DIST` | `client/dist` next to the server bundle | Where the built client lives.        |

Redeploys and restarts drop games in progress (there is no persistence in v1). Clients notice
the restart, reconnect automatically and show "That lobby does not exist" if their game is gone.

### Build the image yourself

```bash
docker build -t chaos-gambit .
docker run --rm -p 3000:3000 chaos-gambit
# open http://localhost:3000
```

## Project layout

```
shared/   pure game engine, cards, protocol (TypeScript, imported by both sides)
server/   Express (+ static client, /health) and the WebSocket game server
client/   React + Vite app
tools/    bot simulator, card test generator
e2e/      Playwright specs
docs/     decisions and progress
```

## Credits

See the in-game **Credits** screen. Pieces are drawn for this project, card art is procedural and
sound effects are synthesized in the browser, so there are no third-party art or audio assets.
