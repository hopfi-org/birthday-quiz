import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devices, expect, type Page, test } from "@playwright/test";
import { AppProcess } from "./helpers/app-process.ts";
import { createQuizWithQuestion, joinUrlOf } from "./helpers/host.ts";

test("a restart mid-Question and mid-Leaderboard resumes the Game with identical Scores", async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), "birthday-quiz-e2e-"));
  const app = await AppProcess.create(dataDir);
  await app.start();
  const contexts = [];
  try {
    const presenterContext = await browser.newContext({ ...devices["Desktop Chrome"], baseURL: app.url });
    contexts.push(presenterContext);
    const presenter = await presenterContext.newPage();
    await createQuizWithQuestion(presenter, "Crash night", "cake1234"); // "Who baked the cake?" Anna (correct) / Ben
    await presenter.getByRole("button", { name: "Start Game" }).click();
    await expect(presenter).toHaveURL(/\/present\/\w+$/);
    const joinUrl = joinUrlOf(presenter);

    const phones: Page[] = [];
    for (let i = 0; i < 2; i++) {
      const context = await browser.newContext({ ...devices["Pixel 7"] });
      contexts.push(context);
      const page = await context.newPage();
      await page.goto(joinUrl);
      await page.getByRole("button", { name: "Join the Game" }).click();
      await expect(page.getByTestId("my-alias")).toBeVisible();
      phones.push(page);
    }
    const [right, slow] = phones;
    const alias = await right.getByTestId("my-alias").innerText();
    await expect(presenter.getByTestId("player-count")).toHaveText("2");

    // Mid-Question: one Player has answered, the other has not.
    await presenter.getByRole("button", { name: "Show first Question" }).click();
    await right.getByRole("button", { name: "Anna" }).click();
    await expect(presenter.getByTestId("answered-count")).toContainText("1 answered");

    await app.restart();

    // The Presenter Screen is reopened (a fresh page, as after a crash); the phones just reconnect.
    const reopened = await presenterContext.newPage();
    await reopened.goto(presenter.url());
    await presenter.close();
    await expect(reopened.getByTestId("question-text")).toHaveText("Who baked the cake?");
    await expect(reopened.getByTestId("answered-count")).toContainText("1 answered");
    await expect(right.getByTestId("locked")).toBeVisible({ timeout: 15_000 });
    await expect(right.getByRole("button", { name: "Anna" })).toHaveClass(/chosen/);
    await slow.getByRole("button", { name: "Ben" }).click();
    await expect(reopened.getByTestId("answered-count")).toContainText("2 answered");

    await reopened.getByRole("button", { name: "Close answers" }).click();
    await reopened.getByRole("button", { name: "Reveal answer" }).click();
    await reopened.getByRole("button", { name: "Show Leaderboard" }).click();
    const rows = reopened.getByRole("list", { name: "Leaderboard" }).getByRole("listitem");
    await expect(rows).toHaveCount(2);
    // The Leaderboard first shows the previous Scores, then counts up to the new ones.
    await expect(reopened.getByRole("list", { name: "Leaderboard" })).toHaveAttribute("data-stage", "done", { timeout: 5000 });
    const scores = await rows.locator(".score").allInnerTexts();
    expect(Number(scores[0])).toBeGreaterThanOrEqual(500);
    expect(scores[1]).toBe("0");
    const board = await rows.allInnerTexts();

    await app.restart();

    // Mid-Leaderboard: same Scores on the Presenter Screen (after a plain reload) and on the phones.
    await reopened.reload();
    await expect(rows).toHaveCount(2);
    expect(await rows.allInnerTexts()).toEqual(board);
    await expect(right.getByTestId("rank")).toHaveText("1", { timeout: 15_000 });
    await expect(right.getByTestId("points")).toHaveText(`+${scores[0]}`);
    await expect(slow.getByTestId("rank")).toHaveText("2");
    expect(await right.getByTestId("my-alias").count()).toBe(0); // the result screen, not the lobby
    expect(board[0]).toContain(alias.replace(/^\S+\s/, ""));

    // The Game carries on from there.
    await reopened.getByRole("button", { name: "Finish Game" }).click();
    await expect(reopened.getByRole("heading", { name: "Final Leaderboard" })).toBeVisible();
    await expect(right.getByTestId("my-score")).toHaveText(scores[0]);
  } finally {
    for (const context of contexts) await context.close();
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
