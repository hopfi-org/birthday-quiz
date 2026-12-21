import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Alias } from "./alias-pool.ts";
import { MAX_UPLOAD_BYTES, processImage } from "./images.ts";
import type { Games } from "./games.ts";
import { Questions, type QuestionInput, TRUE_FALSE_OPTIONS } from "./questions.ts";
import type { Quizzes } from "./quizzes.ts";

const MIN_PASSWORD_LENGTH = 4;
const MAX_TITLE_LENGTH = 100;

const MAX_QUESTIONS_PER_QUIZ = 100;
const MAX_AD_HOC_QUESTIONS = 20;
const MAX_EXPECTED_PLAYERS = 200;
const MAX_ALIASES = 200;
const MAX_ALIAS_NAME_LENGTH = 40;
const MAX_ALIAS_ICON_LENGTH = 16;
/** Wrong passwords allowed per Quiz within the window; slows down guessing the Host password. */
const MAX_FAILED_LOGINS = 10;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;

/** The JSON body as an object; anything else (invalid JSON, null, a number) becomes {}. */
async function bodyOf(c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, any>> {
  const body = await c.req.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, any>) : {};
}

const text = (value: unknown, max: number): string | undefined =>
  typeof value === "string" && value.trim() && value.trim().length <= max ? value.trim() : undefined;

const MAX_QUESTION_LENGTH = 300;
const MAX_OPTION_LENGTH = 100;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
const DEFAULT_TIME_LIMIT_SECONDS = 20;
const TIME_LIMIT_RANGE = [5, 120] as const;

/** Returns the validated Question, or an error message for the Host. */
function parseQuestion(body: any): QuestionInput | string {
  const kind = body?.kind ?? "multiple_choice";
  if (kind !== "multiple_choice" && kind !== "true_false") return "The Question must be multiple choice or true/false";
  const questionText = text(body?.text, MAX_QUESTION_LENGTH);
  if (!questionText) return `The question text is required (up to ${MAX_QUESTION_LENGTH} characters)`;
  const timeLimit = parseTimeLimit(body.timeLimitSeconds);
  if (typeof timeLimit === "string") return timeLimit;
  if (kind === "true_false") {
    if (body.correctIndex !== 0 && body.correctIndex !== 1) return "Mark True or False as the correct answer";
    return { kind, text: questionText, options: TRUE_FALSE_OPTIONS, correctIndex: body.correctIndex, timeLimitSeconds: timeLimit };
  }
  const raw: unknown = body.options;
  if (!Array.isArray(raw) || raw.length < MIN_OPTIONS || raw.length > MAX_OPTIONS)
    return `Give ${MIN_OPTIONS} to ${MAX_OPTIONS} answer options`;
  const options = raw.map((o) => text(o, MAX_OPTION_LENGTH));
  if (options.some((o) => o === undefined)) return `Every answer option needs text (up to ${MAX_OPTION_LENGTH} characters)`;
  const correctIndex = body.correctIndex;
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length)
    return "Mark one of the answer options as correct";
  return { kind, text: questionText, options: options as string[], correctIndex, timeLimitSeconds: timeLimit };
}

/** The time limit in seconds (the default when absent), or an error message for the Host. */
function parseTimeLimit(value: unknown): number | string {
  const seconds = value ?? DEFAULT_TIME_LIMIT_SECONDS;
  if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < TIME_LIMIT_RANGE[0] || seconds > TIME_LIMIT_RANGE[1])
    return `The time limit must be ${TIME_LIMIT_RANGE[0]} to ${TIME_LIMIT_RANGE[1]} seconds`;
  return seconds;
}

/** Returns the validated Aliases, or an error message for the Host. */
function parseAliases(raw: unknown): Alias[] | string {
  if (!Array.isArray(raw) || raw.length > MAX_ALIASES) return `Give a list of up to ${MAX_ALIASES} Aliases`;
  const aliases: Alias[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const name = text(item?.name, MAX_ALIAS_NAME_LENGTH);
    const icon = text(item?.icon, MAX_ALIAS_ICON_LENGTH);
    if (!name) return `Every Alias needs a name (up to ${MAX_ALIAS_NAME_LENGTH} characters)`;
    if (!icon) return `Every Alias needs an icon`;
    if (seen.has(name.toLowerCase())) return `Two Aliases are both called "${name}"`;
    seen.add(name.toLowerCase());
    aliases.push({ name, icon });
  }
  return aliases;
}

export function quizRoutes(quizzes: Quizzes, questions: Questions, games: Games): Hono {
  const routes = new Hono();
  const failedLogins = new Map<string, { count: number; windowEnds: number }>();

  /** Every route under /api/quizzes/:id except login needs this Quiz's Host token. */
  const requireHost: MiddlewareHandler = async (c, next) => {
    const id = c.req.param("id") ?? "";
    const token = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    if (!token || !quizzes.tokenOpens(id, token)) return c.json({ error: "Host password required" }, 401);
    await next();
  };

  routes.get("/", (c) => c.json(quizzes.list()));

  routes.post("/", async (c) => {
    const body = await bodyOf(c);
    const title = text(body.title, MAX_TITLE_LENGTH);
    const password = typeof body.password === "string" ? body.password : "";
    if (!title) return c.json({ error: "A title is required" }, 400);
    if (password.length < MIN_PASSWORD_LENGTH)
      return c.json({ error: `The password needs at least ${MIN_PASSWORD_LENGTH} characters` }, 400);
    return c.json(await quizzes.create(title, password), 201);
  });

  routes.post("/:id/login", async (c) => {
    const body = await bodyOf(c);
    const id = c.req.param("id");
    const now = Date.now();
    let failures = failedLogins.get(id);
    if (!failures || failures.windowEnds <= now) failures = { count: 0, windowEnds: now + LOGIN_WINDOW_MS };
    if (failures.count >= MAX_FAILED_LOGINS)
      return c.json({ error: "Too many wrong passwords. Try again in a few minutes." }, 429);
    const token = await quizzes.login(id, typeof body.password === "string" ? body.password : "");
    if (token) return c.json({ token });
    failedLogins.set(id, { ...failures, count: failures.count + 1 });
    return c.json({ error: "Wrong password" }, 401);
  });

  routes.use("/:id", requireHost);
  routes.use("/:id/*", requireHost);

  routes.get("/:id", (c) => {
    const quiz = quizzes.find(c.req.param("id"));
    return quiz ? c.json({ ...quiz, questions: questions.list(quiz.id) }) : c.json({ error: "Not found" }, 404);
  });

  routes.patch("/:id", async (c) => {
    const body = await bodyOf(c);
    const id = c.req.param("id");
    const hasTitle = body.title !== undefined;
    const hasCount = body.adHocCount !== undefined;
    const title = text(body.title, MAX_TITLE_LENGTH);
    if (hasTitle && !title) return c.json({ error: "A title is required" }, 400);
    const count = body.adHocCount;
    if (hasCount && (!Number.isInteger(count) || count < 0 || count > MAX_AD_HOC_QUESTIONS))
      return c.json({ error: `The number of Ad Hoc Questions must be 0 to ${MAX_AD_HOC_QUESTIONS}` }, 400);
    const hasExpected = body.expectedPlayers !== undefined;
    const expected = body.expectedPlayers;
    if (hasExpected && (!Number.isInteger(expected) || expected < 0 || expected > MAX_EXPECTED_PLAYERS))
      return c.json({ error: `The number of expected Players must be 0 to ${MAX_EXPECTED_PLAYERS}` }, 400);
    if (!hasTitle && !hasCount && !hasExpected) return c.json({ error: "Nothing to change" }, 400);
    if (title) quizzes.rename(id, title);
    if (hasCount) quizzes.setAdHocCount(id, count);
    if (hasExpected) quizzes.setExpectedPlayers(id, expected);
    return c.json(quizzes.find(id));
  });

  routes.put("/:id/aliases", async (c) => {
    const aliases = parseAliases((await bodyOf(c)).aliases);
    if (typeof aliases === "string") return c.json({ error: aliases }, 400);
    quizzes.setAliases(c.req.param("id"), aliases);
    return c.json(aliases);
  });

  routes.post("/:id/games", (c) => {
    const game = games.start(c.req.param("id"));
    return game ? c.json(game, 201) : c.json({ error: "Add at least one Question before starting a Game" }, 400);
  });

  routes.post("/:id/questions", async (c) => {
    const input = parseQuestion(await bodyOf(c));
    if (typeof input === "string") return c.json({ error: input }, 400);
    if (questions.list(c.req.param("id")).length >= MAX_QUESTIONS_PER_QUIZ)
      return c.json({ error: `A Quiz can have at most ${MAX_QUESTIONS_PER_QUIZ} Questions` }, 400);
    return c.json(questions.add(c.req.param("id"), input), 201);
  });

  // Registered before `/:questionId` so "order" is not read as a Question id.
  routes.put("/:id/questions/order", async (c) => {
    const body = await bodyOf(c);
    const order: unknown = body.order;
    if (!Array.isArray(order) || !order.every(Number.isInteger) || !questions.reorder(c.req.param("id"), order))
      return c.json({ error: "The order must list every Question of the Quiz exactly once" }, 400);
    return c.json(questions.list(c.req.param("id")));
  });

  routes.put("/:id/questions/:questionId", async (c) => {
    const input = parseQuestion(await bodyOf(c));
    if (typeof input === "string") return c.json({ error: input }, 400);
    const updated = questions.update(c.req.param("id"), Number(c.req.param("questionId")), input);
    return updated ? c.json(updated) : c.json({ error: "Not found" }, 404);
  });

  routes.delete("/:id/questions/:questionId", (c) =>
    questions.remove(c.req.param("id"), Number(c.req.param("questionId")))
      ? c.body(null, 204)
      : c.json({ error: "Not found" }, 404),
  );

  routes.put(
    "/:id/questions/:questionId/image",
    bodyLimit({
      maxSize: MAX_UPLOAD_BYTES,
      onError: (c) => c.json({ error: `Images can be at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB` }, 413),
    }),
    async (c) => {
      const questionId = Number(c.req.param("questionId"));
      if (!questions.get(c.req.param("id"), questionId)) return c.json({ error: "Not found" }, 404);
      const image = await processImage(Buffer.from(await c.req.arrayBuffer())).catch(() => undefined);
      if (!image) return c.json({ error: "That file is not a usable image (try a JPEG or PNG)" }, 400);
      const updated = questions.setImage(c.req.param("id"), questionId, image);
      return updated ? c.json(updated) : c.json({ error: "Not found" }, 404);
    },
  );

  routes.delete("/:id/questions/:questionId/image", (c) =>
    questions.clearImage(c.req.param("id"), Number(c.req.param("questionId")))
      ? c.body(null, 204)
      : c.json({ error: "Not found" }, 404),
  );

  return routes;
}
