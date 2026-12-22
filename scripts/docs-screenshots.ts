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
  questions: { text: string; options: string[]; correctIndex: number; kind?: "true_false"; pictures?: boolean }[];
  /** Which option each of the 5 Players picks, per Question. */
  picks: number[][];
  labels: { createQuiz: string; addQuestion: string; startGame: string; join: string; next: string[]; finish: string; leaderboard: string; podium: string; reveal: RegExp };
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
      { text: "Which city did Mia move to in 2019?", options: ["Lisbon", "Berlin", "Vienna", "Rome"], correctIndex: 0, pictures: true },
      { text: "What is Mia's favourite ice cream flavour?", options: ["Vanilla", "Pistachio", "Mango"], correctIndex: 1 },
      { text: "Mia has never missed a train.", options: ["True", "False"], correctIndex: 1, kind: "true_false" },
    ],
    picks: [[0, 0, 0], [0, 1, 1], [0, 1, 0], [1, 1, 1], [2, 0, 0]],
    labels: {
      createQuiz: "Create Quiz", addQuestion: "Add Question", startGame: "Start Game", join: "Join the Game",
      next: ["Show first Question", "Close answers", "Reveal answer", "Show Leaderboard", "Next Question"], finish: "Finish Game", leaderboard: "Leaderboard", podium: "Podium", reveal: /^Reveal/,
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
      { text: "In welche Stadt ist Lena 2019 gezogen?", options: ["Lissabon", "Berlin", "Wien", "Rom"], correctIndex: 0, pictures: true },
      { text: "Was ist Lenas Lieblingseissorte?", options: ["Vanille", "Pistazie", "Mango"], correctIndex: 1 },
      { text: "Lena hat noch nie einen Zug verpasst.", options: ["Wahr", "Falsch"], correctIndex: 1, kind: "true_false" },
    ],
    picks: [[0, 0, 0], [0, 1, 1], [0, 1, 0], [1, 1, 1], [2, 0, 0]],
    labels: {
      createQuiz: "Quiz erstellen", addQuestion: "Frage hinzufügen", startGame: "Spiel starten", join: "Dem Spiel beitreten",
      next: ["Erste Frage zeigen", "Antworten schließen", "Antwort aufdecken", "Rangliste zeigen", "Nächste Frage"], finish: "Spiel beenden", leaderboard: "Rangliste", podium: "Siegertreppchen", reveal: /aufdecken/,
    },
  },
};

/** A calm gradient as a stand-in Picture: no photo, so nothing real is shown. `tint` shifts its colours. */
async function demoPicture(width: number, height: number, tint: number): Promise<Buffer> {
  const raw = Buffer.alloc(width * height * 3);
  const byte = (v: number) => Math.min(255, Math.max(0, Math.round(v)));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      raw[i] = byte(80 + (x / width) * 120 + tint);
      raw[i + 1] = byte(120 + (y / height) * 80 - tint / 2);
      raw[i + 2] = byte(220 - (x / width) * 90 - tint);
    }
  return sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

/** Three Pictures for the first Question: landscape, portrait and square, as a Host might pick them. */
const DEMO_PICTURES: [number, number, number][] = [[640, 427, 0], [400, 560, 40], [480, 480, -40]];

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

    // 1. Step 1 of the creation wizard, Basics (driven through the real screen).
    await page.goto(`${app.url}/host/new`);
    await page.getByRole("textbox").first().fill(demo.title);
    await page.locator('input[type="password"]').fill(PASSWORD);
    await page.locator("select").selectOption(language);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await shot(page, "wizard-basics");
    await page.getByRole("button", { name: demo.labels.createQuiz }).click();
    await page.waitForURL(/\/host\/\w+\?step=questions$/);
    const quizId = new URL(page.url()).pathname.split("/").pop()!;
    const token = (await page.evaluate((id) => localStorage.getItem(`host-token:${id}`), quizId))!;

    // The Host's Questions, Aliases and settings, stored through the API (the screens above and below show them).
    const pictures = await Promise.all(DEMO_PICTURES.map(([w, h, tint]) => demoPicture(w, h, tint)));
    for (const q of demo.questions) {
      const created = await api(app, "POST", `/api/quizzes/${quizId}/questions`, token, {
        kind: q.kind, text: q.text, options: q.options, correctIndex: q.correctIndex, timeLimitSeconds: 20,
      });
      if (q.pictures)
        for (const picture of pictures) await api(app, "POST", `/api/quizzes/${quizId}/questions/${created.id}/pictures`, token, picture);
    }
    await api(app, "PUT", `/api/quizzes/${quizId}/aliases`, token, { aliases: demo.aliases });
    await api(app, "PATCH", `/api/quizzes/${quizId}`, token, { adHocCount: 2, expectedPlayers: 5 });

    // 2. The wizard's last step, then the tabs of the Quiz editor: Settings, the Question form, Aliases.
    await page.goto(`${app.url}/host/${quizId}?step=review`);
    await page.locator(".summary").waitFor();
    await shot(page.locator(".wizard"), "wizard-review");
    await page.goto(`${app.url}/host/${quizId}?tab=settings`);
    await page.locator(".summary").waitFor();
    await shot(page, "quiz-editor");
    // The form of the first Question: its Pictures and the preview of the Presenter Screen.
    await page.goto(`${app.url}/host/${quizId}`);
    await page.locator(".thumb").first().waitFor();
    await page.getByRole("button", { name: /^(Edit|Bearbeiten)$/ }).first().click();
    const form = page.locator("ol.questions form");
    await form.locator(".slide .print").nth(DEMO_PICTURES.length - 1).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll("img")].every((img) => img.complete));
    await page.setViewportSize({ width: DESKTOP.width, height: 1600 });
    await shot(form, "question-form");
    await page.setViewportSize(DESKTOP);
    await page.getByRole("button", { name: /^(Cancel|Abbrechen)$/ }).click();
    await page.goto(`${app.url}/host/${quizId}?tab=aliases`);
    await page.getByTestId("alias-count").waitFor();
    await shot(page.locator(".tab-panel"), "alias-editor");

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
    // The Host controls hide until the mouse moves: wake them before each Presenter shot, so the guide shows them
    // with their keyboard shortcuts, whatever the timing.
    const presenterShot = async (name: string) => {
      await page.mouse.move(640, 300);
      await page.mouse.move(650, 310);
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".host-controls")!).opacity === "1");
      await shot(page, name);
    };
    await page.locator(".players li").last().evaluate((li) => Promise.all(li.getAnimations().map((a) => a.finished)));
    await presenterShot("presenter-lobby");

    // 4. Question 1: open, everyone answers, close, reveal, Leaderboard.
    const [showFirst, closeAnswers, reveal, showBoard, nextQuestion] = demo.labels.next;
    const click = (label: string) => page.getByRole("button", { name: label, exact: true }).click();
    await click(showFirst);
    await phones[0].locator(".answer-buttons").waitFor();
    // The first phone answers before its shot, so the guide shows the chosen tile marked.
    for (const [i, phone] of phones.entries()) {
      await phone.getByRole("button", { name: demo.questions[0].options[demo.picks[i][0]], exact: true }).click();
      if (i === 0) {
        await phone.locator(".chosen-mark").waitFor();
        await phoneShot(phone, "player-answer", 640);
      }
    }
    await page.getByTestId("answered-count").getByText(/5/).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll(".print")].every((img) => (img as HTMLImageElement).complete));
    await presenterShot("presenter-question");
    await click(closeAnswers);
    await click(reveal);
    await click(showBoard);
    const board = page.locator('.leaderboard[data-stage="done"]');
    await board.waitFor();

    // 5. The remaining Questions, then the final screen. After Question 2 the Leaderboard has Movement and callouts:
    // the fourth Player climbs (the clock is fixed, so every right answer is worth 1000).
    for (const q of [1, 2]) {
      await click(nextQuestion);
      await phones[0].locator(".answer-buttons").waitFor();
      for (const [i, phone] of phones.entries()) await phone.getByRole("button", { name: demo.questions[q].options[demo.picks[i][q]], exact: true }).click();
      await page.getByTestId("answered-count").getByText(/5/).waitFor();
      await click(closeAnswers);
      await click(reveal);
      if (q === 1) {
        await phones[3].getByTestId("movement").waitFor();
        await phoneShot(phones[3], "player-result", 300);
      }
      await click(showBoard);
      await board.waitFor();
      if (q === 1) await presenterShot("presenter-leaderboard");
    }
    await click(demo.labels.finish);
    // The Podium over the collage of the first Question's Pictures. The demo's tie (two Players on 2nd place) leaves
    // 3rd place empty, so two steps reveal it; the keyboard does it, and the Host controls hide again for the shot.
    await page.getByRole("region", { name: demo.labels.podium }).waitFor();
    const revealed = page.locator('.podium-step[data-revealed="true"]');
    for (const step of [1, 2]) {
      await page.locator(".host-controls button", { hasText: demo.labels.reveal }).waitFor();
      await page.keyboard.press("Space");
      await revealed.nth(step - 1).waitFor();
    }
    await page.locator(".host-controls button").waitFor({ state: "detached" });
    await page.waitForFunction(() => [...document.querySelectorAll(".collage .print")].every((img) => (img as HTMLImageElement).complete));
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".host-controls")!).opacity === "0", undefined, { timeout: 10_000 });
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
