/**
 * Load test (issue #50): a full Game with many concurrent Players against the load-test Docker instance.
 * Run with `npm run test:load`; knobs are LOAD_* environment variables (see config.ts and the README).
 */
import { execFile, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { loadConfig, type LoadConfig } from "./config.ts";
import { type GameRun, playGame, propagation, setUpGame } from "./game.ts";
import { Metrics, summarize, type Summary } from "./metrics.ts";
import { Presenter } from "./presenter.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const PROJECT = "birthday-quiz-loadtest";
const COMPOSE = ["compose", "-p", PROJECT, "-f", join(ROOT, "docker-compose.loadtest.yml")];
const run = promisify(execFile);
const log = (line: string) => console.log(`[load] ${line}`);

function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer()
      .once("error", () => resolve(false))
      .listen(port, () => probe.close(() => resolve(true)));
  });
}

function docker(args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", [...COMPOSE, ...args], { cwd: ROOT, env, stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code) => (code === 0 ? resolve() : reject(new Error(`docker compose ${args[0]} exited with ${code}`))));
  });
}

/** Samples the container's CPU and memory every couple of seconds while the Game runs. */
function sampleContainer(env: NodeJS.ProcessEnv) {
  const samples: { cpu: number; memMiB: number }[] = [];
  let running = true;
  const loop = (async () => {
    const id = (await run("docker", [...COMPOSE, "ps", "-q", "app"], { cwd: ROOT, env })).stdout.trim();
    while (running && id) {
      try {
        const { stdout } = await run("docker", ["stats", "--no-stream", "--format", "{{.CPUPerc}};{{.MemUsage}}", id]);
        const [cpu, mem] = stdout.trim().split(";");
        const [amount, unit] = /([\d.]+)\s*([KMG]i?B)/.exec(mem)?.slice(1) ?? ["0", "MiB"];
        const factor = unit.startsWith("G") ? 1024 : unit.startsWith("K") ? 1 / 1024 : 1;
        samples.push({ cpu: Number.parseFloat(cpu), memMiB: Number(amount) * factor });
      } catch {
        /* the sampler is a nice-to-have */
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
  })().catch(() => {});
  return {
    samples,
    stop: async () => {
      running = false;
      await loop;
    },
  };
}

const fmt = (n: number) => (Number.isNaN(n) ? "-" : n.toFixed(0).padStart(6));
const row = (label: string, s: Summary, extra = "") =>
  `  ${label.padEnd(22)} ${fmt(s.p50)} ${fmt(s.p95)} ${fmt(s.max)} ${String(s.count).padStart(6)}  ${extra}`;

function report(config: LoadConfig, metrics: Metrics, run: GameRun | undefined, container: { cpu: number; memMiB: number }[]) {
  const endpoints = Object.fromEntries(
    [...metrics.latencies].map(([label, samples]) => [label, { ...summarize(samples), statuses: Object.fromEntries(metrics.statuses.get(label)!) }]),
  );
  // Per phase: the time until the last Player saw the step (what the room waits for), and every single Player's delay.
  const phases = new Map<string, { all: number[]; slowest: number[] }>();
  for (const step of metrics.propagation) {
    const phase = step.key.split(" ")[0] + (step.key.includes("(Ad Hoc)") ? " (Ad Hoc)" : "");
    let entry = phases.get(phase);
    if (!entry) phases.set(phase, (entry = { all: [], slowest: [] }));
    entry.all.push(...step.perPlayer);
    if (step.perPlayer.length) entry.slowest.push(Math.max(...step.perPlayer));
  }
  const slowestPerStep = metrics.propagation.filter((s) => s.perPlayer.length).map((s) => Math.max(...s.perPlayer));
  const everyPlayer = metrics.propagation.flatMap((s) => s.perPlayer);
  const propagationP95 = summarize(slowestPerStep).p95;
  const answerP95 = summarize(metrics.latencies.get("answer") ?? []).p95;

  const thresholdFailures: string[] = [];
  if (!(propagationP95 <= config.p95PropagationMs))
    thresholdFailures.push(`p95 Host step → all Players ${propagationP95.toFixed(0)} ms > ${config.p95PropagationMs} ms`);
  if (!(answerP95 <= config.p95AnswerMs)) thresholdFailures.push(`p95 answer POST ${answerP95.toFixed(0)} ms > ${config.p95AnswerMs} ms`);
  const failures = [...metrics.failures, ...thresholdFailures];

  console.log("\n=== Load test report ===");
  if (run) console.log(`Game ${run.gameId}: ${run.players.filter((p) => p.token).length} Players, ${run.steps.length} Host steps, ${(run.durationMs / 1000).toFixed(0)} s`);
  console.log(`\nRequests (ms)             p50    p95    max  count  statuses`);
  for (const [label, s] of Object.entries(endpoints))
    console.log(row(label, s, Object.entries(s.statuses).map(([code, n]) => `${code}×${n}`).join(" ")));
  console.log(`\nLive updates: Host step → Player sees it (ms)`);
  console.log(`  ${"".padEnd(22)}    p50    p95    max  count`);
  console.log(row("every Player", summarize(everyPlayer)));
  console.log(row("slowest Player/step", summarize(slowestPerStep)));
  for (const [phase, { slowest }] of phases) console.log(row(`  ${phase}`, summarize(slowest), "(slowest Player per step)"));
  if (container.length) {
    const cpu = summarize(container.map((c) => c.cpu));
    const mem = summarize(container.map((c) => c.memMiB));
    console.log(`\nContainer (limit ${config.url ? "n/a" : `${process.env.LOAD_CPUS ?? 1} CPU, ${process.env.LOAD_MEM ?? "512m"}`}): CPU p50 ${cpu.p50.toFixed(0)}% / max ${cpu.max.toFixed(0)}%, memory max ${mem.max.toFixed(0)} MiB`);
  }
  const unique = [...new Set(failures)];
  console.log(unique.length ? `\nFAILED (${failures.length}):` : "\nPASSED: no errors, all thresholds met.");
  for (const f of unique.slice(0, 50)) console.log(`  ✗ ${f}${failures.filter((x) => x === f).length > 1 ? ` (×${failures.filter((x) => x === f).length})` : ""}`);
  if (unique.length > 50) console.log(`  … ${unique.length - 50} more, see the JSON file`);

  const dir = join(ROOT, "tests/load/results");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `load-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(
    file,
    JSON.stringify(
      {
        config,
        passed: failures.length === 0,
        failures,
        durationMs: run?.durationMs,
        endpoints,
        propagation: {
          everyPlayer: summarize(everyPlayer),
          slowestPerStep: summarize(slowestPerStep),
          phases: Object.fromEntries([...phases].map(([k, v]) => [k, { everyPlayer: summarize(v.all), slowestPerStep: summarize(v.slowest) }])),
          steps: metrics.propagation.map((s) => ({ key: s.key, missing: s.missing, ...summarize(s.perPlayer) })),
        },
        container,
        scores: run?.players.map((p) => p.score),
      },
      null,
      2,
    ),
  );
  console.log(`\nRaw numbers: ${file}`);
  return failures.length === 0;
}

async function main() {
  const config = loadConfig();
  const metrics = new Metrics();
  const env = { ...process.env, LOAD_PORT: String(config.port) };
  const base = config.url ?? `http://localhost:${config.port}`;
  let ownsInstance = false;
  let sampler: ReturnType<typeof sampleContainer> | undefined;
  let gameRun: GameRun | undefined;
  const presenter = new Presenter(metrics);

  try {
    if (!config.url) {
      if (!(await portFree(config.port))) {
        console.error(`Port ${config.port} is in use. Free it or pick another one, e.g. LOAD_PORT=3300 npm run test:load`);
        process.exit(2);
      }
      log(`Building and starting the load-test instance on ${base} …`);
      ownsInstance = true;
      await docker(["up", "-d", "--build", "--wait"], env);
    }
    log("Creating the Quiz and starting a Game …");
    const setup = await setUpGame(base, config);
    await presenter.open(base, setup.quizId, setup.gameId, setup.hostToken);
    if (ownsInstance) sampler = sampleContainer(env);
    gameRun = await playGame(base, config, metrics, setup, log);
    propagation(gameRun, metrics);
    await presenter.checkFinale();
  } catch (error) {
    metrics.fail(`Aborted: ${(error as Error).message}`);
  } finally {
    await sampler?.stop();
    await presenter.close();
    if (ownsInstance && !config.keep) {
      log("Removing the load-test instance and its data …");
      await docker(["down", "-v", "--remove-orphans"], env).catch((e) => console.error(e));
    } else if (ownsInstance) log(`Left running (LOAD_KEEP=1). Remove with: docker ${COMPOSE.join(" ")} down -v`);
  }
  const passed = report(config, metrics, gameRun, sampler?.samples ?? []);
  process.exit(passed ? 0 : 1);
}

await main();
