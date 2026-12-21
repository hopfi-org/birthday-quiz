/**
 * Regenerates the screenshots of the Host guide (src/client/help/img/<language>/*.png).
 *
 * Starts the built app on a temporary data directory, seeds a fictional demo Quiz per Language, drives the real
 * screens and writes the PNGs. Run it on demand when the UI changes: `npm run docs:screenshots` (builds first).
 * Output is repeatable: the app runs with DEMO_SEED (fixed Join Code, Aliases, Game id, clock), and the address
 * shown on screen is the placeholder below, so the QR code reveals no real address.
 */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, devices, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";
import { AppProcess } from "../tests/e2e/helpers/app-process.ts";

type Language = "en" | "de";

const PLACEHOLDER_URL = "http://192.168.1.20";
const OUT = resolve("src/client/help/img");
const PASSWORD = "cake2026";
const DESKTOP = { width: 1100, height: 760 };
const PRESENTER = { width: 1280, height: 720 };

interface Demo {
  title: string;
  locale: string;
  aliases: { name: string; icon: string }[];
  questions: { text: string; options: string[]; correctIndex: number; kind?: "true_false"; image?: boolean }[];
  /** Which option each of the 5 Players picks, per Question. */
  picks: number[][];
  labels: { createQuiz: string; addQuestion: string; startGame: string; join: string; next: string[]; finish: string; leaderboard: string };
}

const DEMOS: Record<Language, Demo> = {
  en: {
    title: "Mia's 30th Birthday",
    locale: "en-US",
    aliases: [
      { name: "Captain Confetti", icon: "🎈" },
      { name: "Sir Cake-a-lot", icon: "🎂" },
      { name: "Disco Duchess", icon: "🕺" },
      { name: "Pizza Wizard", icon: "🧙" },
    ],
    questions: [
      { text: "Which city did Mia move to in 2019?", options: ["Lisbon", "Berlin", "Vienna", "Rome"], correctIndex: 0, image: true },
      { text: "What is Mia's favourite ice cream flavour?", options: ["Vanilla", "Pistachio", "Mango"], correctIndex: 1 },
      { text: "Mia has never missed a train.", options: ["True", "False"], correctIndex: 1, kind: "true_false" },
    ],
    picks: [[0, 0, 0], [0, 1, 1], [0, 1, 0], [1, 1, 1], [2, 0, 0]],
    labels: {
      createQuiz: "Create Quiz", addQuestion: "Add Question", startGame: "Start Game", join: "Join the Game",
      next: ["Show first Question", "Close answers", "Reveal answer", "Show Leaderboard", "Next Question"], finish: "Finish Game", leaderboard: "Leaderboard",
    },
  },
  de: {
    title: "Lenas 30. Geburtstag",
    locale: "de-DE",
    aliases: [
      { name: "Käpt'n Konfetti", icon: "🎈" },
      { name: "Sir Kuchenlot", icon: "🎂" },
      { name: "Disco-Herzogin", icon: "🕺" },
      { name: "Pizza-Zauberer", icon: "🧙" },
    ],
    questions: [
      { text: "In welche Stadt ist Lena 2019 gezogen?", options: ["Lissabon", "Berlin", "Wien", "Rom"], correctIndex: 0, image: true },
      { text: "Was ist Lenas Lieblingseissorte?", options: ["Vanille", "Pistazie", "Mango"], correctIndex: 1 },
      { text: "Lena hat noch nie einen Zug verpasst.", options: ["Wahr", "Falsch"], correctIndex: 1, kind: "true_false" },
    ],
    picks: [[0, 0, 0], [0, 1, 1], [0, 1, 0], [1, 1, 1], [2, 0, 0]],
    labels: {
      createQuiz: "Quiz erstellen", addQuestion: "Frage hinzufügen", startGame: "Spiel starten", join: "Dem Spiel beitreten",
      next: ["Erste Frage zeigen", "Antworten schließen", "Antwort aufdecken", "Rangliste zeigen", "Nächste Frage"], finish: "Spiel beenden", leaderboard: "Rangliste",
    },
  },
};

/** A calm gradient as a Question's background image: no photo, so nothing real is shown. */
async function backgroundImage(): Promise<Buffer> {
  const width = 640;
  const height = 360;
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      raw[i] = 80 + Math.round((x / width) * 120);
      raw[i + 1] = 120 + Math.round((y / height) * 80);
      raw[i + 2] = 220 - Math.round((x / width) * 90);
    }
  return sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

async function api(app: AppProcess, method: string, path: string, token: string | undefined, body?: unknown): Promise<any> {
  const res = await fetch(`${app.url}${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body && !Buffer.isBuffer(body) ? { "content-type": "application/json" } : {}) },
    body: body === undefined ? undefined : Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path} failed: ${res.status} ${await res.text()}`);
  return res.status === 204 ? undefined : res.json();
}

async function generate(browser: Browser, language: Language): Promise<void> {
  const demo = DEMOS[language];
  const out = join(OUT, language);
  mkdirSync(out, { recursive: true });
  const shot = async (page: Page | ReturnType<Page["locator"]>, name: string) => {
    await page.screenshot({ path: join(out, `${name}.png`) });
  };

  /** A phone screen cropped to its content: the rest of the tall viewport is empty. */
  const phoneShot = (phone: Page, name: string, height: number) =>
    phone.screenshot({ path: join(out, `${name}.png`), clip: { x: 0, y: 0, width: 412, height } });

  const dataDir = mkdtempSync(join(tmpdir(), "quiz-docs-"));
  const app = await AppProcess.create(dataDir);
  await app.start({ DEMO_SEED: "1", BASE_URL: PLACEHOLDER_URL, TICK_MS: "200" });
  try {
    const host = await browser.newContext({ viewport: DESKTOP, locale: demo.locale });
    const page = await host.newPage();
    // Dates are frozen in every browser page, so the Question countdown always reads its full time limit.
    await page.clock.setFixedTime(new Date("2026-01-01T18:00:00Z"));

    // 1. Quiz list with the create form (driven through the real screen).
    await page.goto(`${app.url}/host`);
    await page.getByRole("textbox").first().fill(demo.title);
    await page.locator('input[type="password"]').fill(PASSWORD);
    await page.locator("select").selectOption(language);
    await shot(page, "quiz-list");
    await page.getByRole("button", { name: demo.labels.createQuiz }).click();
    await page.waitForURL(/\/host\/\w+$/);
    const quizId = page.url().split("/").pop()!;
    const token = (await page.evaluate((id) => localStorage.getItem(`host-token:${id}`), quizId))!;

    // The Host's Questions, Aliases and settings, stored through the API (the screens above and below show them).
    const image = await backgroundImage();
    for (const q of demo.questions) {
      const created = await api(app, "POST", `/api/quizzes/${quizId}/questions`, token, {
        kind: q.kind, text: q.text, options: q.options, correctIndex: q.correctIndex, timeLimitSeconds: 20,
      });
      if (q.image) await api(app, "PUT", `/api/quizzes/${quizId}/questions/${created.id}/image`, token, image);
    }
    await api(app, "PUT", `/api/quizzes/${quizId}/aliases`, token, { aliases: demo.aliases });
    await api(app, "PATCH", `/api/quizzes/${quizId}`, token, { adHocCount: 2, expectedPlayers: 5 });

    // 2. Quiz editor, Question form, Alias editor.
    await page.goto(`${app.url}/host/${quizId}`);
    await page.getByRole("list").first().waitFor();
    await page.locator(".thumb").waitFor();
    await page.setViewportSize({ width: DESKTOP.width, height: 450 }); // ends below the Ad Hoc settings
    await shot(page, "quiz-editor");
    await page.setViewportSize(DESKTOP);
    await page.getByRole("button", { name: demo.labels.addQuestion }).click();
    const form = page.locator("section", { has: page.locator("h3") });
    await form.locator("textarea, input").first().fill(demo.questions[1].text);
    await form.getByRole("textbox").nth(1).fill(demo.questions[1].options[0]);
    await form.getByRole("textbox").nth(2).fill(demo.questions[1].options[1]);
    await shot(form, "question-form");
    await page.getByRole("button", { name: /^(Cancel|Abbrechen)$/ }).click();
    await shot(page.locator("section", { has: page.locator('[data-testid="alias-count"]') }), "alias-editor");

    // 3. Start the Game: Presenter Screen with the lobby.
    await page.getByRole("button", { name: demo.labels.startGame }).click();
    await page.waitForURL(/\/present\/\w+$/);
    const gameId = page.url().split("/").pop()!;

    const phones: Page[] = [];
    for (let i = 0; i < 5; i++) {
      const context = await browser.newContext({ ...devices["Pixel 7"], deviceScaleFactor: 1, locale: demo.locale });
      const phone = await context.newPage();
      await phone.clock.setFixedTime(new Date("2026-01-01T18:00:00Z"));
      await phone.goto(`${app.url}/play/${gameId}`);
      await phone.getByRole("button", { name: demo.labels.join }).waitFor();
      if (i === 0) await phoneShot(phone, "player-join", 380);
      if (i === 3) await phone.locator('input[type="checkbox"]').check();
      await phone.getByRole("button", { name: demo.labels.join }).click();
      await phone.getByTestId("my-alias").waitFor();
      phones.push(phone);
    }
    await page.setViewportSize(PRESENTER);
    await page.getByTestId("player-count").getByText("5").waitFor();
    await shot(page, "presenter-lobby");

    // 4. Question 1: open, everyone answers, close, reveal, Leaderboard.
    const [showFirst, closeAnswers, reveal, showBoard, nextQuestion] = demo.labels.next;
    const click = (label: string) => page.getByRole("button", { name: label, exact: true }).click();
    await click(showFirst);
    await phones[0].locator(".answer-buttons").waitFor();
    await phoneShot(phones[0], "player-answer", 560);
    for (const [i, phone] of phones.entries()) await phone.getByRole("button", { name: demo.questions[0].options[demo.picks[i][0]], exact: true }).click();
    await page.getByTestId("answered-count").getByText(/5/).waitFor();
    await page.setViewportSize({ width: PRESENTER.width, height: 900 }); // tall enough for the picture and all options
    await shot(page, "presenter-question");
    await page.setViewportSize(PRESENTER);
    await click(closeAnswers);
    await click(reveal);
    await phones[0].getByTestId("result").waitFor();
    await phoneShot(phones[0], "player-result", 220);
    await click(showBoard);
    await page.getByRole("list", { name: demo.labels.leaderboard }).waitFor();
    await shot(page, "presenter-leaderboard");

    // 5. The remaining Questions, then the winner screen.
    for (const q of [1, 2]) {
      await click(nextQuestion);
      await phones[0].locator(".answer-buttons").waitFor();
      for (const [i, phone] of phones.entries()) await phone.getByRole("button", { name: demo.questions[q].options[demo.picks[i][q]], exact: true }).click();
      await page.getByTestId("answered-count").getByText(/5/).waitFor();
      await click(closeAnswers);
      await click(reveal);
      await click(showBoard);
      await page.getByRole("list", { name: demo.labels.leaderboard }).waitFor();
    }
    await click(demo.labels.finish);
    await page.getByTestId("winner").first().waitFor();
    await shot(page, "presenter-winner");
  } finally {
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
}

const browser = await chromium.launch();
try {
  for (const language of ["en", "de"] as const) {
    await generate(browser, language);
    console.log(`Screenshots for ${language} written to ${join(OUT, language)}`);
  }
} finally {
  await browser.close();
}
