# Birthday Quiz

A live party quiz: the Host runs it on a beamer (Presenter Screen), Players answer on their phones. Terms are defined in [GLOSSARY.md](GLOSSARY.md); decisions in [docs/adr/](docs/adr/).

## Run it locally (Docker)

Requires Docker with Compose.

```sh
scripts/setup.sh
```

This builds the image, starts the app and prints the address phones on the same Wi-Fi can open. The address comes from `BASE_URL`, which defaults to your detected LAN IP; override it with `BASE_URL=http://192.168.1.20:3000 scripts/setup.sh` (also how you configure a public address when hosting online). `PORT` changes the port (default 3000). Behind a reverse proxy, set `TRUST_PROXY=1` so the Join Code rate limit (10 wrong codes per minute) tells guests apart by the proxy's `X-Forwarded-For` instead of treating them as one client.

All state lives in `data/` (a single SQLite file), mounted as a volume. Back it up by copying that folder.

Views: `/host` (Host editor), `/present` (Presenter Screen), `/play` (Player View). Health check: `/api/health`.

### Preparing a Quiz

Open `/host`, create a Quiz and choose its Host password (every Quiz has its own). In the Host editor you can add, edit, reorder and delete multiple-choice Questions (2 to 6 answer options, a time limit of 5 to 120 seconds, 20 by default) and upload a background image per Question. Images are resized to fit 1920×1080, stored as JPEG in the database and capped at 10 MB per upload. Editing needs the Host password. Once entered, the browser keeps a Host token that stays valid while it is used and expires after 120 minutes without use, after which the browser asks for the password again. Set `HOST_TOKEN_TIMEOUT_MINUTES` (a positive whole number; the app refuses to start otherwise) to change that, e.g. `HOST_TOKEN_TIMEOUT_MINUTES=30 scripts/setup.sh`. Expired tokens are deleted from the database.

### Running a Game

On the Quiz page in the Host editor, press **Start Game**. This copies the Quiz into a new Game (later edits to the Quiz never reach a running Game) and opens the Presenter Screen at `/present/<game>`, which needs the Quiz's Host password in a browser that has not logged in yet. Show it on the beamer: it displays a QR code for the join address (built from `BASE_URL`), the short address `BASE_URL/play` with a 6-digit Join Code for phones that cannot scan, and the Players who have joined, live.

Players scan the code and tap **Join the Game**. They get a random funny Alias (a name with an icon), no sign-up. A couple or group on one phone can tick the Team box and plays as a single Player. Aliases are never shared within a Game: the Quiz's own Aliases come first, then a built-in pool, and joining is never refused. A phone keeps its Alias after a reload. Players can still join while a Game is running (they start with 0 points), but not after it has finished.

Restart the app with `docker compose restart` only when `BASE_URL` is set in your shell (the compose file requires it); otherwise run `scripts/setup.sh` again, which keeps `data/`.

### Clean up

```sh
scripts/cleanup.sh               # stop and remove containers and the built image, keep data/
scripts/cleanup.sh --delete-data # additionally delete data/ (your Quizzes and Games!)
```

## Develop

Requires Node 24+.

```sh
npm ci
npm run dev:server   # API on :3000
npm run dev:client   # Vite on :5173, proxies /api
```

## Test

```sh
npm run typecheck
npm test                          # integration tests (HTTP endpoints, SSE stream)
npx playwright install chromium   # once
npm run test:e2e                  # builds, starts the app, drives Presenter (desktop) and Player (mobile) contexts
```
