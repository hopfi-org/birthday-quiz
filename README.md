# Birthday Quiz

A live party quiz: the Host runs it on a beamer (Presenter Screen), Players answer on their phones. Terms are defined in [GLOSSARY.md](GLOSSARY.md); decisions in [docs/adr/](docs/adr/).

## Run it locally (Docker)

Requires Docker with Compose.

```sh
scripts/setup.sh
```

This builds the image, starts the app and prints the address phones on the same Wi-Fi can open. The address comes from `BASE_URL`, which defaults to your detected LAN IP; override it with `BASE_URL=http://192.168.1.20:3000 scripts/setup.sh` (also how you configure a public address when hosting online). `PORT` changes the port (default 3000).

All state lives in `data/` (a single SQLite file), mounted as a volume. Back it up by copying that folder.

Views: `/host` (Host editor), `/present` (Presenter Screen), `/play` (Player View). Health check: `/api/health`.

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
