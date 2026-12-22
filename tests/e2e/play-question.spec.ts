import { devices, expect, test } from "@playwright/test";
import { createQuizWithQuestion, joinUrlOf } from "./helpers/host.ts";

test("a full Question with two Players, from show to Leaderboard", async ({ browser }) => {
  const presenterContext = await browser.newContext({ ...devices["Desktop Chrome"] });
  const presenter = await presenterContext.newPage();
  await createQuizWithQuestion(presenter, "Play night", "cake1234"); // "Who baked the cake?" Anna (correct) / Ben
  await presenter.getByRole("button", { name: "Start Game" }).click();
  await expect(presenter).toHaveURL(/\/present\/\w+$/);
  const joinUrl = joinUrlOf(presenter);

  const phones = [];
  for (let i = 0; i < 2; i++) {
    const context = await browser.newContext({ ...devices["Pixel 7"] });
    const page = await context.newPage();
    await page.goto(joinUrl);
    await page.getByRole("button", { name: "Join the Game" }).click();
    await expect(page.getByTestId("my-alias")).toBeVisible();
    phones.push({ context, page });
  }
  const [right, wrong] = phones.map((p) => p.page);
  await expect(presenter.getByTestId("player-count")).toHaveText("2");

  // Show the Question: everyone sees it, the Presenter Screen without the answer.
  await presenter.getByRole("button", { name: "Show first Question" }).click();
  await expect(presenter.getByTestId("question-text")).toHaveText("Who baked the cake?");
  await expect(presenter.getByTestId("countdown")).toBeVisible();
  await expect(right.getByRole("button", { name: "Anna" })).toBeEnabled();

  // The first tap is final.
  await right.getByRole("button", { name: "Anna" }).click();
  await expect(right.getByTestId("locked")).toBeVisible();
  await expect(right.getByRole("button", { name: "Ben" })).toBeDisabled();
  await wrong.getByRole("button", { name: "Ben" }).click();
  await expect(presenter.getByTestId("answered-count")).toContainText("2 answered");

  // Close answers, reveal.
  await presenter.getByRole("button", { name: "Close answers" }).click();
  await expect(presenter.getByTestId("answered-count")).toContainText("answers closed");
  await presenter.getByRole("button", { name: "Reveal answer" }).click();
  await expect(presenter.getByText("✓ Correct")).toBeVisible();
  await expect(right.getByTestId("result")).toHaveText("Correct!");
  await expect(right.getByTestId("rank")).toHaveText("1");
  const points = Number((await right.getByTestId("points").innerText()).replace("+", ""));
  expect(points).toBeGreaterThanOrEqual(500);
  expect(points).toBeLessThanOrEqual(1000);
  await expect(wrong.getByTestId("result")).toHaveText("Wrong");
  await expect(wrong.getByTestId("points")).toHaveText("+0");
  await expect(wrong.getByTestId("rank")).toHaveText("2");

  // Leaderboard.
  await presenter.getByRole("button", { name: "Show Leaderboard" }).click();
  const rows = presenter.getByRole("list", { name: "Leaderboard" }).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator(".score")).toHaveText(String(points));
  await expect(rows.nth(1).locator(".score")).toHaveText("0");

  // Last Question: the Host finishes the Game.
  await presenter.getByRole("button", { name: "Finish Game" }).click();
  await expect(presenter.getByRole("region", { name: "Podium" })).toBeVisible();
  await expect(right.getByRole("heading", { name: "Game over" })).toBeVisible();
  await presenter.getByRole("button", { name: "Reveal 1st place" }).click();
  await expect(presenter.getByTestId("podium-place-1")).toHaveAttribute("data-revealed", "true");
  await expect(right.getByText("You won!")).toBeVisible();
  await expect(wrong.getByText("You finished at rank 2")).toBeVisible();

  for (const context of [presenterContext, ...phones.map((p) => p.context)]) await context.close();
});
