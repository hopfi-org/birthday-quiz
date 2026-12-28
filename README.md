# Birthday Quiz

A live party quiz: the Host runs it on a beamer (Presenter Screen), Players answer on their phones. Terms are defined in [GLOSSARY.md](GLOSSARY.md); decisions in [docs/adr/](docs/adr/).

How to prepare a Quiz and run a Game is explained in the Host guide inside the app: open the Host editor and follow the **Help** link, or go to `/help/en` (English) or `/help/de` (Deutsch). This README covers installation.

## Install and run (Docker)

Requires Docker with Compose, and a laptop on the same Wi-Fi as the Players' phones.

```sh
scripts/setup.sh
```

This builds the image, starts the app and prints the addresses to open, for example:

```text
Phones on the same Wi-Fi: http://192.168.1.20/play
Host editor:              http://192.168.1.20/host
Presenter Screen:         http://192.168.1.20/present
```

The app is published on **port 80**, so the addresses have no port number. On **macOS** the setup script uses **port 8080** instead (see Troubleshooting), so the addresses end in `:8080`. Inside the container it listens on 3000; only the published port changes.

| Setting | Default | Meaning |
| --- | --- | --- |
| `PORT` | `80` (`8080` on macOS) | Port published on the host. `PORT=8080 scripts/setup.sh` prints addresses ending in `:8080`. |
| `BASE_URL` | `http://<detected LAN IP>` | Public address used for the QR code and printed addresses, e.g. `BASE_URL=http://192.168.1.20 scripts/setup.sh`. Set it when the detected address is wrong or when hosting online. |
| `HOST_TOKEN_TIMEOUT_MINUTES` | `120` | Minutes a Host token may sit unused before the Host password is asked again (a positive whole number; the app refuses to start otherwise). |
| `TRUST_PROXY` | off | Set to `1` behind a reverse proxy, so the Join Code rate limit (10 wrong codes per minute) tells guests apart by the proxy's `X-Forwarded-For` instead of treating them as one client. |

Upgrading from an older install that used port 3000: unset any `BASE_URL` ending in `:3000` that you exported in your shell, and run `scripts/setup.sh` again.

Settings are read from the environment of the command, e.g. `PORT=8080 HOST_TOKEN_TIMEOUT_MINUTES=30 scripts/setup.sh`.

Without the script, start it yourself with `BASE_URL=http://192.168.1.20 docker compose up -d --build`. Compose refuses to start when `BASE_URL` is unset. Set `HOST_UID` and `HOST_GID` (`id -u`, `id -g`) too if you want files in `data/` to belong to you.

Views: `/host` (Host editor), `/present` (Presenter Screen), `/play` (Player View). Health check: `/api/health`.

### Data and backup

All state lives in `data/` (a single SQLite file), mounted as a volume. Back it up by copying that folder. Running `scripts/setup.sh` again rebuilds and restarts the app and keeps `data/`.

### Clean up

```sh
scripts/cleanup.sh               # stop and remove containers and the built image, keep data/
scripts/cleanup.sh --delete-data # additionally delete data/ (your Quizzes and Games!)
```

### Troubleshooting

- **Port 80 is already in use** (another web server; the setup script says so when starting fails): pick another port, e.g. `PORT=8080 scripts/setup.sh`. Phones then use the address with `:8080`.
- **Permission denied on port 80 with rootless Docker on Linux:** rootless Docker may refuse ports below 1024. Use `PORT=8080`, or allow it with `sudo sysctl net.ipv4.ip_unprivileged_port_start=80`. The container itself runs as an unprivileged user; that is not the cause.
- **Phones cannot reach the address on macOS, but `localhost` works:** Docker Desktop on macOS publishes ports below 1024 (such as 80) only on loopback and refuses connections from the LAN (the Docker log says `rejected connection … on loopback-only listener`). The setup script therefore defaults to port 8080 on macOS. If you set `PORT=80` there, expect this problem.
- **Phones cannot reach the address:** check that they are on the same Wi-Fi (not a guest network that isolates devices) and that the printed address is your laptop's, otherwise set `BASE_URL`.
- **The app did not start:** `docker compose logs`.

## Develop

Requires Node 24+.

```sh
npm ci
npm run dev:server   # API on :3000
npm run dev:client   # Vite on :5173, proxies /api
```

The Host guide lives in `src/client/help/` (`en.html`, `de.html`, screenshots in `img/<language>/`). After changing a screen, regenerate its screenshots with `npm run docs:screenshots` (builds, starts the app on a temporary data directory with a fictional demo Quiz, needs `npx playwright install chromium`) and commit the changed PNGs. A second run produces identical files.

## Test

```sh
npm run typecheck
npm test                          # integration tests (HTTP endpoints, SSE stream)
npx playwright install chromium   # once
npm run test:e2e                  # builds, starts the app, drives Presenter (desktop) and Player (mobile) contexts
```

### Load test

```sh
npm run test:load                 # needs Docker and Playwright's Chromium; takes about 3 minutes
```

Plays one complete Game against a separate Docker instance (compose project `birthday-quiz-loadtest`, `docker-compose.loadtest.yml`, port 3200, limited to 1 CPU and 512 MB, own data volume). The instance is built from the checkout and removed afterwards, data included, so the party setup and `./data` are never touched. Not part of `test:all` or CI.

What runs: the script creates a Quiz with 15 multiple-choice Questions (5 s time limit, 5 with Pictures) and 5 Ad Hoc Questions. Then 40 simulated Players join at once (half type the Join Code, half use the join URL) and 2 more join after Question 1. They follow the Game over live updates and answer after a random delay, a few of them deliberately too late. The script plays the Host, stepping through every Question, an Ad Hoc Question after every third Leaderboard, and the full Podium. One real Presenter Screen runs in a headless browser the whole time. The Players are simulated at the HTTP level and send the same requests the Player View sends.

The run fails (exit code 1) on any 5xx, a rejected in-time answer, a dropped live-update stream, a Player who never sees a step, a result or final Score that doesn't match the answers sent, a page error on the Presenter Screen or a missing Podium, or a missed threshold: p95 of the time from a Host step until the last Player sees it above 500 ms, or p95 answer latency above 300 ms. The console shows a summary; the raw numbers go to `tests/load/results/*.json` (git-ignored).

Settings (environment variables, defaults in brackets): `LOAD_PLAYERS` (40), `LOAD_LATE_PLAYERS` (2), `LOAD_QUESTIONS` (15), `LOAD_AD_HOC` (5), `LOAD_AD_HOC_EVERY` (3), `LOAD_TIME_LIMIT` (5 s), `LOAD_AD_HOC_WINDOW` (5 s), `LOAD_PICTURE_QUESTIONS` (5), `LOAD_HOLD_MS` (1000), `LOAD_MISS_RATE` (0.05), `LOAD_CORRECT_RATE` (0.6), `LOAD_P95_PROPAGATION_MS` (500), `LOAD_P95_ANSWER_MS` (300), `LOAD_PORT` (3200), `LOAD_CPUS` (1), `LOAD_MEM` (512m). `LOAD_KEEP=1` leaves the instance running afterwards; `LOAD_URL=http://localhost:3000` skips Docker and targets a running app.

The Players run on the same machine as the container, so the measured delays include that machine's own scheduling. Treat the numbers as a lower bound for a real Wi-Fi party.
