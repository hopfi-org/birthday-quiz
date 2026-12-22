import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { AppProcess } from "./helpers/app-process.ts";
import { addQuestion } from "./helpers/host.ts";

const image = (color: string) =>
  sharp({ create: { width: 2400, height: 1600, channels: 3, background: color } }).png().toBuffer();

test("a Quiz with two Questions with Pictures survives a restart of the app", async ({ page, browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), "birthday-quiz-e2e-"));
  const app = await AppProcess.create(dataDir);
  await app.start();
  try {
    await page.goto(`${app.url}/host`);
    await page.getByRole("link", { name: "New Quiz" }).click();
    await page.getByLabel("Quiz title").fill("Anna's 40th");
    await page.getByLabel("Host password").fill("cake1234");
    await page.getByRole("button", { name: "Create Quiz" }).click();
    await expect(page.getByRole("heading", { name: "Step 2 of 4: Questions" })).toBeVisible();

    await addQuestion(page, { text: "Where was Anna born?", options: ["Bonn", "Köln", "Essen"], correct: 1 });
    await addQuestion(page, { text: "How old is Anna today?", options: ["39", "40"], correct: 1, seconds: 30 });

    const cards = page.locator("article.question");
    await expect(cards).toHaveCount(2);
    for (const [i, color] of ["#c82864", "#2864c8"].entries()) {
      await cards.nth(i).getByRole("button", { name: "Edit" }).click();
      await page.getByLabel("Add Pictures").setInputFiles({ name: `picture-${i}.png`, mimeType: "image/png", buffer: await image(color) });
      await expect(page.getByRole("img", { name: "Picture 1 of this Question" })).toBeVisible();
      await page.getByRole("button", { name: "Save Question" }).click();
      await expect(cards.nth(i).getByRole("img", { name: "Picture 1 of this Question" })).toBeVisible();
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
    await reopened.getByRole("button", { name: "Open" }).click();
    await expect(reopened.getByRole("alert")).toHaveText("Wrong password");
    await reopened.getByLabel("Password").fill("cake1234");
    await reopened.getByRole("button", { name: "Open" }).click();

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
      // The Picture really loaded from the database, resized to 1280 px on the longest edge.
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight])).toEqual([1280, 853]);
    }
    await fresh.close();
  } finally {
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
