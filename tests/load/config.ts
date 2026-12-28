/** The load test's knobs, read from LOAD_* environment variables; the defaults are the agreed scenario (issue #50). */
export interface LoadConfig {
  /** Host port of the load-test instance. */
  port: number;
  /** Target an already running app instead of starting the Docker instance (e.g. http://localhost:3000). */
  url: string | undefined;
  /** Leave the Docker instance running after the test, for a look at it or its logs. */
  keep: boolean;
  players: number;
  /** Players who join only after Question 1 is shown. */
  latePlayers: number;
  questions: number;
  adHoc: number;
  /** An Ad Hoc Question follows every n-th prepared Question's Leaderboard. */
  adHocEvery: number;
  /** Time limit of the prepared Questions, in seconds (the app allows 5..120). */
  timeLimitSeconds: number;
  /** How long the Host lets voting on an Ad Hoc Question run at most, in seconds. */
  adHocWindowSeconds: number;
  /** Prepared Questions that carry Pictures. */
  pictureQuestions: number;
  /** How long the Host stays on a reveal or Leaderboard, in ms. */
  holdMs: number;
  /** Share of answers sent on purpose after the voting window. */
  missRate: number;
  /** Share of prepared Questions a Player answers correctly. */
  correctRate: number;
  /** Thresholds (ms). */
  p95PropagationMs: number;
  p95AnswerMs: number;
}

function num(name: string, fallback: number, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${name} must be a number in ${min}..${max}, got "${raw}"`);
  return value;
}

export function loadConfig(): LoadConfig {
  const config: LoadConfig = {
    port: num("LOAD_PORT", 3200, { min: 1, max: 65535 }),
    url: process.env.LOAD_URL || undefined,
    keep: process.env.LOAD_KEEP === "1",
    players: num("LOAD_PLAYERS", 40, { min: 1, max: 2000 }),
    latePlayers: num("LOAD_LATE_PLAYERS", 2, { max: 2000 }),
    questions: num("LOAD_QUESTIONS", 15, { min: 1, max: 100 }),
    adHoc: num("LOAD_AD_HOC", 5, { max: 20 }),
    adHocEvery: num("LOAD_AD_HOC_EVERY", 3, { min: 1 }),
    timeLimitSeconds: num("LOAD_TIME_LIMIT", 5, { min: 5, max: 120 }),
    adHocWindowSeconds: num("LOAD_AD_HOC_WINDOW", 5, { min: 1, max: 30 }),
    pictureQuestions: num("LOAD_PICTURE_QUESTIONS", 5, { max: 100 }),
    holdMs: num("LOAD_HOLD_MS", 1000),
    missRate: num("LOAD_MISS_RATE", 0.05, { max: 1 }),
    correctRate: num("LOAD_CORRECT_RATE", 0.6, { max: 1 }),
    p95PropagationMs: num("LOAD_P95_PROPAGATION_MS", 500),
    p95AnswerMs: num("LOAD_P95_ANSWER_MS", 300),
  };
  config.pictureQuestions = Math.min(config.pictureQuestions, config.questions);
  return config;
}
