import type { LoadConfig } from "./config.ts";
import { type FixtureQuestion, fixturePictures, fixtureQuestions, HOST_PASSWORD, QUIZ_TITLE } from "./fixture.ts";
import type { Metrics } from "./metrics.ts";
import { SseStream } from "./sse.ts";

/** The parts of the server's live state (`lobby` SSE event and advance responses) the load test reads. */
interface PlayState {
  phase: string;
  position: number;
  serverNow: number;
  question: { timeLimitSeconds: number; openedAt: number; correctIndex?: number } | null;
  answeredCount: number;
  adHoc: { slot: number; total: number } | null;
  podium: { places: unknown[]; revealed: number } | null;
}

interface Live {
  status: string;
  players: unknown[];
  play: PlayState;
}

/** One Host step as everyone should see it: phase, position, Ad Hoc slot and Podium step. */
const stepKey = (s: PlayState) => `${s.phase}:${s.position}:${s.adHoc?.slot ?? 0}:${s.podium?.revealed ?? 0}`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const random = (min: number, max: number) => min + Math.random() * (max - min);

interface Answer {
  /** `q<position>` for a prepared Question, `a<slot>` for an Ad Hoc one. */
  instance: string;
  choice: number;
  accepted: boolean;
}

/** What the Host knows that Players use to check their results: the correct answer of each Question instance. */
type Truth = Map<string, number>;

/** A phone, at the HTTP level: what the Player View requests, in the same order and on the same triggers. */
class VirtualPlayer {
  token = "";
  joinedAt = Infinity;
  /** Every change of step this Player saw, with the time it arrived. */
  readonly seen: { key: string; at: number }[] = [];
  readonly answers: Answer[] = [];
  score: number | undefined;
  private stream: SseStream | undefined;
  private lastKey = "";
  private answeredInstances = new Set<string>();
  /** Answers sent or scheduled, by Question instance; settled once the server has replied. */
  private pending = new Map<string, Promise<void>>();
  private readonly base: string;
  private readonly gameId: string;
  private readonly index: number;
  private readonly metrics: Metrics;
  private readonly config: LoadConfig;
  private readonly questions: FixtureQuestion[];
  private readonly truth: Truth;

  constructor(base: string, gameId: string, index: number, metrics: Metrics, config: LoadConfig, questions: FixtureQuestion[], truth: Truth) {
    this.base = base;
    this.gameId = gameId;
    this.index = index;
    this.metrics = metrics;
    this.config = config;
    this.questions = questions;
    this.truth = truth;
  }

  get name() {
    return `Player ${this.index + 1}`;
  }

  /** Half the Players type the Join Code, half scan the QR code (the join URL). */
  async join(joinCode: string): Promise<void> {
    const m = this.metrics;
    if (this.index % 2 === 0) {
      await m.request("page", `${this.base}/play`);
      const res = await m.request("join.byCode", `${this.base}/api/games/by-code/${joinCode}`);
      if (res?.status !== 200) return m.fail(`${this.name}: Join Code lookup answered ${res?.status}`);
    } else {
      await m.request("page", `${this.base}/play/${this.gameId}`);
    }
    await m.request("game", `${this.base}/api/games/${this.gameId}`);
    const res = await m.request("join", `${this.base}/api/games/${this.gameId}/players`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ isTeam: false }),
    });
    if (res?.status !== 201) return m.fail(`${this.name}: joining answered ${res?.status}`);
    this.token = ((await res.json()) as { token: string }).token;
    await this.me();
    this.joinedAt = performance.now();
    this.stream = new SseStream(
      `${this.base}/api/games/${this.gameId}/stream`,
      (event, data, at) => event === "lobby" && this.onLive(JSON.parse(data) as Live, at),
      (reason) => m.fail(`${this.name}: live updates dropped (${reason})`),
    );
  }

  private auth() {
    return { authorization: `Bearer ${this.token}` };
  }

  private async me(): Promise<Record<string, any> | undefined> {
    const res = await this.metrics.request("me", `${this.base}/api/games/${this.gameId}/players/me`, { headers: this.auth() });
    if (res?.status !== 200) {
      this.metrics.fail(`${this.name}: reading own state answered ${res?.status}`);
      return undefined;
    }
    return (await res.json()) as Record<string, any>;
  }

  private onLive(live: Live, at: number): void {
    const play = live.play;
    const key = stepKey(play);
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.seen.push({ key, at });
    // The Player View re-reads its own answer and result on every step.
    const instance = this.instanceOf(play);
    void this.me().then((me) => (me && play.phase === "revealed" ? this.checkResult(me, instance) : undefined));
    if (play.phase === "question" && play.question) this.scheduleAnswer(play, at);
  }

  private instanceOf(play: PlayState) {
    return play.adHoc ? `a${play.adHoc.slot}` : `q${play.position}`;
  }

  private scheduleAnswer(play: PlayState, receivedAt: number): void {
    const question = play.question!;
    const instance = this.instanceOf(play);
    if (this.answeredInstances.has(instance)) return;
    this.answeredInstances.add(instance);
    const windowMs = (play.adHoc ? this.config.adHocWindowSeconds : question.timeLimitSeconds) * 1000;
    // When the Question opened, on this process's clock.
    const openedLocal = receivedAt - (play.serverNow - question.openedAt);
    const miss = Math.random() < this.config.missRate;
    const delay = miss ? windowMs + 600 : random(0.06, 0.9) * windowMs;
    // A late joiner may arrive after its planned moment: answer at once if still well inside the window.
    if (!miss && openedLocal + delay < performance.now() && performance.now() > openedLocal + 0.9 * windowMs) return;
    const choice = play.adHoc
      ? Math.round(Math.random())
      : this.pickChoice(this.questions[play.position - 1]);
    this.pending.set(
      instance,
      new Promise<void>((resolve) =>
        setTimeout(() => void this.answer(instance, choice, !miss).finally(resolve), Math.max(0, openedLocal + delay - performance.now())),
      ),
    );
  }

  private pickChoice(q: FixtureQuestion): number {
    if (Math.random() < this.config.correctRate) return q.correctIndex;
    const wrong = q.options.map((_, i) => i).filter((i) => i !== q.correctIndex);
    return wrong[Math.floor(Math.random() * wrong.length)];
  }

  private async answer(instance: string, choice: number, inTime: boolean): Promise<void> {
    const res = await this.metrics.request(inTime ? "answer" : "answer.late", `${this.base}/api/games/${this.gameId}/answers`, {
      method: "POST",
      headers: { ...this.auth(), "content-type": "application/json" },
      body: JSON.stringify({ choiceIndex: choice }),
    });
    const accepted = res?.status === 201;
    this.answers.push({ instance, choice, accepted });
    if (inTime && !accepted) this.metrics.fail(`${this.name}: in-time answer to ${instance} answered ${res?.status}`);
  }

  /** After a reveal, the result must agree with what this Player sent and with the correct answer. */
  private async checkResult(me: Record<string, any>, instance: string): Promise<void> {
    const result = me.result as { correct: boolean; points: number; correctIndex: number } | undefined;
    if (!result) return;
    // The answer's own response may still be on its way: the server accepted it before the reveal either way.
    await this.pending.get(instance);
    const sent = this.answers.find((a) => a.instance === instance && a.accepted);
    if (!sent) {
      if (result.points !== 0) this.metrics.fail(`${this.name}: ${result.points} points for ${instance} without an answer`);
      return;
    }
    const expectCorrect = sent.choice === result.correctIndex;
    if (result.correct !== expectCorrect) this.metrics.fail(`${this.name}: result for ${instance} says correct=${result.correct}`);
    const [min, max] = expectCorrect ? [500, 1000] : [0, 0];
    if (result.points < min || result.points > max) this.metrics.fail(`${this.name}: ${result.points} points for ${instance}`);
  }

  /** The final Score must lie between 500 and 1000 points per accepted correct answer. */
  async checkScore(): Promise<void> {
    if (!this.token) return;
    const me = await this.me();
    if (!me) return;
    this.score = me.score as number;
    const correct = this.answers.filter((a) => a.accepted && this.truth.get(a.instance) === a.choice).length;
    if (this.score < 500 * correct || this.score > 1000 * correct)
      this.metrics.fail(`${this.name}: Score ${this.score} for ${correct} correct answers`);
  }

  close(): void {
    this.stream?.close();
  }
}

export interface Step {
  key: string;
  phase: string;
  startedAt: number;
}

export interface GameRun {
  gameId: string;
  quizId: string;
  hostToken: string;
  players: VirtualPlayer[];
  steps: Step[];
  durationMs: number;
}

/** Creates the predefined Quiz through the Host API. */
async function createQuiz(base: string, config: LoadConfig, questions: FixtureQuestion[]) {
  const json = { "content-type": "application/json" };
  const post = async (path: string, body: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}${path}`, { method: "POST", headers: { ...json, ...headers }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`Setup: POST ${path} answered ${res.status}: ${await res.text()}`);
    return res.json() as Promise<any>;
  };
  const { id: quizId, token } = await post("/api/quizzes", { title: QUIZ_TITLE, password: HOST_PASSWORD, language: "en" });
  const auth = { authorization: `Bearer ${token}` };
  const patched = await fetch(`${base}/api/quizzes/${quizId}`, {
    method: "PATCH",
    headers: { ...json, ...auth },
    body: JSON.stringify({ adHocCount: config.adHoc, expectedPlayers: Math.min(200, config.players + config.latePlayers) }),
  });
  if (!patched.ok) throw new Error(`Setup: setting the Ad Hoc count answered ${patched.status}`);
  // Spread the Questions with Pictures over the Quiz.
  const withPictures = new Set(Array.from({ length: config.pictureQuestions }, (_, i) => Math.floor((i * questions.length) / config.pictureQuestions)));
  for (const [i, q] of questions.entries()) {
    const created = await post(`/api/quizzes/${quizId}/questions`, { ...q, kind: "multiple_choice", timeLimitSeconds: config.timeLimitSeconds }, auth);
    if (!withPictures.has(i)) continue;
    for (const picture of await fixturePictures(i)) {
      const res = await fetch(`${base}/api/quizzes/${quizId}/questions/${created.id}/pictures`, {
        method: "POST",
        headers: { ...auth, "content-type": "image/jpeg" },
        body: new Uint8Array(picture),
      });
      if (!res.ok) throw new Error(`Setup: uploading a Picture answered ${res.status}`);
    }
  }
  const game = await post(`/api/quizzes/${quizId}/games`, {}, auth);
  const info = (await (await fetch(`${base}/api/games/${game.id}`)).json()) as { joinCode: string };
  return { quizId, hostToken: token as string, gameId: game.id as string, joinCode: info.joinCode };
}

export async function setUpGame(base: string, config: LoadConfig) {
  const questions = fixtureQuestions(config.questions);
  return { questions, ...(await createQuiz(base, config, questions)) };
}

/** Plays the whole Game: Players join, the Host steps through every Question, Ad Hoc slot and the Podium. */
export async function playGame(
  base: string,
  config: LoadConfig,
  metrics: Metrics,
  setup: Awaited<ReturnType<typeof setUpGame>>,
  log: (line: string) => void,
): Promise<GameRun> {
  const { gameId, hostToken, joinCode, questions } = setup;
  const truth: Truth = new Map(questions.map((q, i) => [`q${i + 1}`, q.correctIndex]));
  const total = config.players + config.latePlayers;
  const players = Array.from({ length: total }, (_, i) => new VirtualPlayer(base, gameId, i, metrics, config, questions, truth));
  const steps: Step[] = [];
  const started = performance.now();

  // The Host's screen follows the Game too; it tells the Host how many have answered.
  let live: PlayState | undefined;
  const hostStream = new SseStream(
    `${base}/api/games/${gameId}/stream`,
    (event, data) => {
      if (event === "lobby") live = (JSON.parse(data) as Live).play;
    },
    (reason) => metrics.fail(`Host: live updates dropped (${reason})`),
  );

  let state: PlayState | undefined;
  const advance = async (options: { to?: "adhoc" | "quiz"; correctIndex?: number } = {}) => {
    const seen = state ? { phase: state.phase, position: state.position, podiumRevealed: state.podium?.revealed ?? 0 } : undefined;
    const startedAt = performance.now();
    const res = await metrics.request("advance", `${base}/api/games/${gameId}/advance`, {
      method: "POST",
      headers: { authorization: `Bearer ${hostToken}`, "content-type": "application/json" },
      body: JSON.stringify({ ...seen, ...options }),
    });
    if (res?.status !== 200) throw new Error(`Host: advancing answered ${res?.status}: ${await res?.text()}`);
    state = (await res.json()) as PlayState;
    const phase = state.adHoc && state.phase === "question" ? "question (Ad Hoc)" : state.podium?.revealed ? "podium" : state.phase;
    steps.push({ key: stepKey(state), phase, startedAt });
    return state;
  };

  /** Waits until every joined Player has answered, or the voting window (plus a little) is over. */
  const waitForAnswers = async (windowSeconds: number) => {
    const deadline = performance.now() + windowSeconds * 1000 + 300;
    while (performance.now() < deadline) {
      const joined = players.filter((p) => p.token).length;
      if (live && live.phase === "question" && live.answeredCount >= joined) return;
      await sleep(50);
    }
  };

  const onTime = players.slice(0, config.players);
  const late = players.slice(config.players);
  log(`${onTime.length} Players join at once…`);
  await Promise.all(onTime.map((p) => p.join(joinCode)));
  log(`${onTime.filter((p) => p.token).length} joined.`);
  let lateJoining: Promise<unknown> = Promise.resolve();

  let adHocLeft = config.adHoc;
  let adHocSlot = 0;
  for (let q = 1; q <= questions.length; q++) {
    log(`Question ${q}/${questions.length}`);
    await advance();
    if (q === 1 && late.length) lateJoining = sleep(500).then(() => Promise.all(late.map((p) => p.join(joinCode))));
    await waitForAnswers(config.timeLimitSeconds);
    await advance();
    await advance();
    await sleep(config.holdMs);
    await advance();
    await sleep(config.holdMs);

    // One Ad Hoc Question after every n-th Leaderboard; whatever is left after the last one.
    const runNow = q === questions.length ? adHocLeft : q % config.adHocEvery === 0 ? Math.min(1, adHocLeft) : 0;
    for (let i = 0; i < runNow; i++) {
      adHocSlot += 1;
      log(`  Ad Hoc Question ${adHocSlot}/${config.adHoc}`);
      await advance(i === 0 ? { to: "adhoc" } : {});
      await waitForAnswers(config.adHocWindowSeconds);
      await advance();
      const correctIndex = Math.round(Math.random());
      truth.set(`a${adHocSlot}`, correctIndex);
      await advance({ correctIndex });
      await sleep(config.holdMs);
      await advance();
      await sleep(config.holdMs);
    }
    adHocLeft -= runNow;
    if (runNow > 0) await advance({ to: "quiz" });
  }
  await lateJoining;

  log("Finale: Podium");
  await advance();
  while (state!.podium && state!.podium.revealed < state!.podium.places.length) {
    await sleep(config.holdMs);
    await advance();
  }
  // Let the last updates arrive before Scores are checked and streams close.
  await sleep(1000);
  await Promise.all(players.map((p) => p.checkScore()));
  const durationMs = performance.now() - started;
  hostStream.close();
  for (const p of players) p.close();
  return { gameId, quizId: setup.quizId, hostToken, players, steps, durationMs };
}

/** For every Host step: how long each Player who had joined by then took to see it. */
export function propagation(run: GameRun, metrics: Metrics): void {
  for (const step of run.steps) {
    const perPlayer: number[] = [];
    let missing = 0;
    for (const p of run.players) {
      if (p.joinedAt > step.startedAt) continue;
      const seen = p.seen.find((s) => s.key === step.key && s.at >= step.startedAt);
      if (seen) perPlayer.push(seen.at - step.startedAt);
      else missing++;
    }
    if (missing) metrics.fail(`${missing} Players never saw step ${step.key}`);
    metrics.propagation.push({ key: `${step.phase} ${step.key}`, perPlayer, missing });
  }
}
