import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { AppProcess } from "./helpers/app-process.ts";

const image = (color: string) =>
  sharp({ create: { width: 2400, height: 1600, channels: 3, background: color } }).png().toBuffer();

async function addQuestion(page: Page, q: { text: string; options: string[]; correct: number; seconds?: number }) {
  await page.getByRole("button", { name: "Add Question" }).click();
  await page.getByLabel("Question text").fill(q.text);
  for (const [i, option] of q.options.entries()) {
    if (i >= 2) await page.getByRole("button", { name: "Add option" }).click();
    await page.getByLabel(`Option ${i + 1}`, { exact: true }).fill(option);
  }
  await page.getByLabel(`Option ${q.correct + 1} is correct`).check();
  if (q.seconds) await page.getByLabel("Time limit (seconds)").fill(String(q.seconds));
  await page.getByRole("button", { name: "Add Question", exact: true }).last().click();
}

test("a Quiz with two image Questions survives a restart of the app", async ({ page, browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), "birthday-quiz-e2e-"));
  const app = await AppProcess.create(dataDir);
  await app.start();
  try {
    await page.goto(`${app.url}/host`);
    await page.getByLabel("Quiz title").fill("Anna's 40th");
    await page.getByLabel("Host password").fill("cake1234");
    await page.getByRole("button", { name: "Create Quiz" }).click();
    await expect(page.getByLabel("Quiz title")).toHaveValue("Anna's 40th");

    await addQuestion(page, { text: "Where was Anna born?", options: ["Bonn", "Köln", "Essen"], correct: 1 });
    await addQuestion(page, { text: "How old is Anna today?", options: ["39", "40"], correct: 1, seconds: 30 });

    const cards = page.locator("article.question");
    await expect(cards).toHaveCount(2);
    for (const [i, color] of ["#c82864", "#2864c8"].entries()) {
      await cards.nth(i).getByLabel("Background image").setInputFiles({
        name: `background-${i}.png`,
        mimeType: "image/png",
        buffer: await image(color),
      });
      await expect(cards.nth(i).getByRole("img")).toBeVisible();
    }

    // Reorder: the second Question moves to the top.
    await cards.nth(1).getByRole("button", { name: "Move up" }).click();
    await expect(cards.first().getByRole("heading")).toHaveText("How old is Anna today?");

    await app.restart();

    // A fresh browser context has no stored Host token: the password is needed again.
    const fresh = await browser.newContext();
    const reopened = await fresh.newPage();
    await reopened.goto(`${app.url}/host`);
    await reopened.getByRole("link", { name: "Anna's 40th" }).click();
    await reopened.getByLabel("Password").fill("wrong");
    await reopened.getByRole("button", { name: "Open Quiz" }).click();
    await expect(reopened.getByRole("alert")).toHaveText("Wrong password");
    await reopened.getByLabel("Password").fill("cake1234");
    await reopened.getByRole("button", { name: "Open Quiz" }).click();

    const restored = reopened.locator("article.question");
    await expect(restored).toHaveCount(2);
    await expect(restored.nth(0).getByRole("heading")).toHaveText("How old is Anna today?");
    await expect(restored.nth(0)).toContainText("Time limit: 30 s");
    await expect(restored.nth(0)).toContainText("40 (correct)");
    await expect(restored.nth(1).getByRole("heading")).toHaveText("Where was Anna born?");
    await expect(restored.nth(1)).toContainText("Köln (correct)");
    await expect(restored.nth(1)).toContainText("Time limit: 20 s");
    for (const i of [0, 1]) {
      const img = restored.nth(i).getByRole("img");
      await expect(img).toBeVisible();
      // The picture really loaded from the database, resized to fit Full HD.
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight])).toEqual([1620, 1080]);
    }
    await fresh.close();
  } finally {
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
