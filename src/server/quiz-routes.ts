import { type Context, Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Alias } from "./alias-pool.ts";
import { isLanguage, requestLanguage } from "./language.ts";
import { type Messages, messages } from "./messages.ts";
import { MAX_UPLOAD_BYTES, processImage } from "./images.ts";
import type { Games } from "./games.ts";
import { isPictureSeed, MAX_PICTURES_PER_QUESTION } from "./pictures.ts";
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
function parseQuestion(body: any, m: Messages): QuestionInput | string {
  const kind = body?.kind ?? "multiple_choice";
  if (kind !== "multiple_choice" && kind !== "true_false") return m.questionKind;
  const questionText = text(body?.text, MAX_QUESTION_LENGTH);
  if (!questionText) return m.questionTextRequired(MAX_QUESTION_LENGTH);
  const timeLimit = parseTimeLimit(body.timeLimitSeconds, m);
  if (typeof timeLimit === "string") return timeLimit;
  if (kind === "true_false") {
    if (body.correctIndex !== 0 && body.correctIndex !== 1) return m.markTrueOrFalse;
    return { kind, text: questionText, options: TRUE_FALSE_OPTIONS, correctIndex: body.correctIndex, timeLimitSeconds: timeLimit };
  }
  const raw: unknown = body.options;
  if (!Array.isArray(raw) || raw.length < MIN_OPTIONS || raw.length > MAX_OPTIONS)
    return m.optionCount(MIN_OPTIONS, MAX_OPTIONS);
  const options = raw.map((o) => text(o, MAX_OPTION_LENGTH));
  if (options.some((o) => o === undefined)) return m.optionTextRequired(MAX_OPTION_LENGTH);
  const correctIndex = body.correctIndex;
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length)
    return m.markCorrectOption;
  return { kind, text: questionText, options: options as string[], correctIndex, timeLimitSeconds: timeLimit };
}

/** The time limit in seconds (the default when absent), or an error message for the Host. */
function parseTimeLimit(value: unknown, m: Messages): number | string {
  const seconds = value ?? DEFAULT_TIME_LIMIT_SECONDS;
  if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < TIME_LIMIT_RANGE[0] || seconds > TIME_LIMIT_RANGE[1])
    return m.timeLimitRange(TIME_LIMIT_RANGE[0], TIME_LIMIT_RANGE[1]);
  return seconds;
}

/** Returns the validated Aliases, or an error message for the Host. */
function parseAliases(raw: unknown, m: Messages): Alias[] | string {
  if (!Array.isArray(raw) || raw.length > MAX_ALIASES) return m.aliasList(MAX_ALIASES);
  const aliases: Alias[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const name = text(item?.name, MAX_ALIAS_NAME_LENGTH);
    const icon = text(item?.icon, MAX_ALIAS_ICON_LENGTH);
    if (!name) return m.aliasNameRequired(MAX_ALIAS_NAME_LENGTH);
    if (!icon) return m.aliasIconRequired;
    if (seen.has(name.toLowerCase())) return m.aliasDuplicate(name);
    seen.add(name.toLowerCase());
    aliases.push({ name, icon });
  }
  return aliases;
}

export function quizRoutes(quizzes: Quizzes, questions: Questions, games: Games): Hono {
  const routes = new Hono();
  /** Screens outside a Quiz (list, create, login) speak the browser's language. */
  const browserMessages = (c: Context) => messages(requestLanguage(c.req.raw.headers));
  /** Inside a Quiz, messages are in the Quiz's Language. */
  const quizMessages = (c: Context) => messages(quizzes.languageOf(c.req.param("id") ?? ""));
  const failedLogins = new Map<string, { count: number; windowEnds: number }>();

  /** Every route under /api/quizzes/:id except login needs this Quiz's Host token. */
  const requireHost: MiddlewareHandler = async (c, next) => {
    const id = c.req.param("id") ?? "";
    const token = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    if (!token || !quizzes.tokenOpens(id, token)) return c.json({ error: browserMessages(c).hostPasswordRequired }, 401);
    await next();
  };

  routes.get("/", (c) => c.json(quizzes.list()));

  routes.post("/", async (c) => {
    const body = await bodyOf(c);
    const m = browserMessages(c);
    const title = text(body.title, MAX_TITLE_LENGTH);
    const password = typeof body.password === "string" ? body.password : "";
    if (!title) return c.json({ error: m.titleRequired }, 400);
    if (password.length < MIN_PASSWORD_LENGTH) return c.json({ error: m.passwordTooShort(MIN_PASSWORD_LENGTH) }, 400);
    if (body.language !== undefined && !isLanguage(body.language)) return c.json({ error: m.invalidLanguage }, 400);
    return c.json(await quizzes.create(title, password, body.language), 201);
  });

  routes.post("/:id/login", async (c) => {
    const body = await bodyOf(c);
    const id = c.req.param("id");
    const now = Date.now();
    let failures = failedLogins.get(id);
    if (!failures || failures.windowEnds <= now) failures = { count: 0, windowEnds: now + LOGIN_WINDOW_MS };
    if (failures.count >= MAX_FAILED_LOGINS)
      return c.json({ error: browserMessages(c).tooManyLogins }, 429);
    const token = await quizzes.login(id, typeof body.password === "string" ? body.password : "");
    if (token) return c.json({ token });
    failedLogins.set(id, { ...failures, count: failures.count + 1 });
    return c.json({ error: browserMessages(c).wrongPassword }, 401);
  });

  routes.use("/:id", requireHost);
  routes.use("/:id/*", requireHost);

  routes.get("/:id", (c) => {
    const quiz = quizzes.find(c.req.param("id"));
    return quiz ? c.json({ ...quiz, questions: questions.list(quiz.id) }) : c.json({ error: quizMessages(c).notFound }, 404);
  });

  routes.patch("/:id", async (c) => {
    const body = await bodyOf(c);
    const id = c.req.param("id");
    const m = quizMessages(c);
    const hasTitle = body.title !== undefined;
    const hasCount = body.adHocCount !== undefined;
    const title = text(body.title, MAX_TITLE_LENGTH);
    if (hasTitle && !title) return c.json({ error: m.titleRequired }, 400);
    const count = body.adHocCount;
    if (hasCount && (!Number.isInteger(count) || count < 0 || count > MAX_AD_HOC_QUESTIONS))
      return c.json({ error: m.adHocCountRange(MAX_AD_HOC_QUESTIONS) }, 400);
    const hasExpected = body.expectedPlayers !== undefined;
    const expected = body.expectedPlayers;
    if (hasExpected && (!Number.isInteger(expected) || expected < 0 || expected > MAX_EXPECTED_PLAYERS))
      return c.json({ error: m.expectedPlayersRange(MAX_EXPECTED_PLAYERS) }, 400);
    const hasLanguage = body.language !== undefined;
    if (hasLanguage && !isLanguage(body.language)) return c.json({ error: m.invalidLanguage }, 400);
    if (!hasTitle && !hasCount && !hasExpected && !hasLanguage) return c.json({ error: m.nothingToChange }, 400);
    if (title) quizzes.rename(id, title);
    if (hasLanguage) quizzes.setLanguage(id, body.language);
    if (hasCount) quizzes.setAdHocCount(id, count);
    if (hasExpected) quizzes.setExpectedPlayers(id, expected);
    return c.json(quizzes.find(id));
  });

  routes.put("/:id/aliases", async (c) => {
    const aliases = parseAliases((await bodyOf(c)).aliases, quizMessages(c));
    if (typeof aliases === "string") return c.json({ error: aliases }, 400);
    quizzes.setAliases(c.req.param("id"), aliases);
    return c.json(aliases);
  });

  routes.post("/:id/games", (c) => {
    const game = games.start(c.req.param("id"));
    return game ? c.json(game, 201) : c.json({ error: quizMessages(c).addQuestionFirst }, 400);
  });

  routes.post("/:id/questions", async (c) => {
    const input = parseQuestion(await bodyOf(c), quizMessages(c));
    if (typeof input === "string") return c.json({ error: input }, 400);
    if (questions.list(c.req.param("id")).length >= MAX_QUESTIONS_PER_QUIZ)
      return c.json({ error: quizMessages(c).tooManyQuestions(MAX_QUESTIONS_PER_QUIZ) }, 400);
    return c.json(questions.add(c.req.param("id"), input), 201);
  });

  // Registered before `/:questionId` so "order" is not read as a Question id.
  routes.put("/:id/questions/order", async (c) => {
    const body = await bodyOf(c);
    const order: unknown = body.order;
    if (!Array.isArray(order) || !order.every(Number.isInteger) || !questions.reorder(c.req.param("id"), order))
      return c.json({ error: quizMessages(c).badOrder }, 400);
    return c.json(questions.list(c.req.param("id")));
  });

  routes.put("/:id/questions/:questionId", async (c) => {
    const input = parseQuestion(await bodyOf(c), quizMessages(c));
    if (typeof input === "string") return c.json({ error: input }, 400);
    const updated = questions.update(c.req.param("id"), Number(c.req.param("questionId")), input);
    return updated ? c.json(updated) : c.json({ error: quizMessages(c).notFound }, 404);
  });

  routes.delete("/:id/questions/:questionId", (c) =>
    questions.remove(c.req.param("id"), Number(c.req.param("questionId")))
      ? c.body(null, 204)
      : c.json({ error: quizMessages(c).notFound }, 404),
  );

  routes.post(
    "/:id/questions/:questionId/pictures",
    bodyLimit({
      maxSize: MAX_UPLOAD_BYTES,
      onError: (c) => c.json({ error: quizMessages(c).imageTooLarge(MAX_UPLOAD_BYTES / 1024 / 1024) }, 413),
    }),
    async (c) => {
      const quizId = c.req.param("id");
      const questionId = Number(c.req.param("questionId"));
      const m = quizMessages(c);
      const question = questions.get(quizId, questionId);
      if (!question) return c.json({ error: m.notFound }, 404);
      // Checked before decoding, so a full Question costs no image work; addPicture checks again.
      if (question.pictures.length >= MAX_PICTURES_PER_QUESTION)
        return c.json({ error: m.tooManyPictures(MAX_PICTURES_PER_QUESTION) }, 400);
      // Optional: the layout seed a preview already used for this Picture.
      const rawSeed = c.req.query("seed");
      const seed = rawSeed === undefined ? undefined : /^\d+$/.test(rawSeed) ? Number(rawSeed) : NaN;
      if (seed !== undefined && !isPictureSeed(seed)) return c.json({ error: m.badPictureSeed }, 400);
      const image = await processImage(Buffer.from(await c.req.arrayBuffer())).catch(() => undefined);
      if (!image) return c.json({ error: m.badImage }, 400);
      const updated = questions.addPicture(quizId, questionId, image, seed);
      if (updated === "full") return c.json({ error: m.tooManyPictures(MAX_PICTURES_PER_QUESTION) }, 400);
      return updated ? c.json(updated, 201) : c.json({ error: m.notFound }, 404);
    },
  );

  routes.delete("/:id/questions/:questionId/pictures/:pictureId", (c) =>
    questions.removePicture(c.req.param("id"), Number(c.req.param("questionId")), c.req.param("pictureId"))
      ? c.body(null, 204)
      : c.json({ error: quizMessages(c).notFound }, 404),
  );

  return routes;
}
