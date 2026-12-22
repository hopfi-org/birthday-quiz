import { devices, expect, test } from "@playwright/test";
import { addTrueFalseQuestion, createQuiz, joinUrlOf } from "./helpers/host.ts";

test("a true/false Question and two Ad Hoc Questions, with the Host leaving Ad Hoc mode early", async ({ browser }) => {
  const presenterContext = await browser.newContext({ ...devices["Desktop Chrome"] });
  const presenter = await presenterContext.newPage();
  await createQuiz(presenter, "Ad Hoc night", "cake1234");
  await addTrueFalseQuestion(presenter, { text: "Anna was born in spring.", correct: "True" });
  await expect(presenter.locator("article.question")).toContainText("True (correct)");
  await presenter.getByLabel(/Ad Hoc Questions/).fill("3");
  await presenter.getByLabel(/Ad Hoc Questions/).blur();
  await expect(presenter.getByTestId("adhoc-status")).toHaveText("Saved ✓");
  await presenter.reload();
  await expect(presenter.getByLabel(/Ad Hoc Questions/)).toHaveValue("3");

  await presenter.getByRole("button", { name: "Start Game" }).click();
  await expect(presenter).toHaveURL(/\/present\/\w+$/);
  const joinUrl = joinUrlOf(presenter);

  const contexts = [presenterContext];
  const phones = [];
  for (let i = 0; i < 2; i++) {
    const context = await browser.newContext({ ...devices["Pixel 7"] });
    contexts.push(context);
    const page = await context.newPage();
    await page.goto(joinUrl);
    await page.getByRole("button", { name: "Join the Game" }).click();
    await expect(page.getByTestId("my-alias")).toBeVisible();
    phones.push(page);
  }
  const [anna, ben] = phones;
  await expect(presenter.getByTestId("player-count")).toHaveText("2");

  // The prepared true/false Question: Anna answers right (True), Ben wrong.
  await presenter.getByRole("button", { name: "Show first Question" }).click();
  await expect(presenter.getByTestId("question-text")).toHaveText("Anna was born in spring.");
  await anna.getByRole("button", { name: "True", exact: true }).click();
  await ben.getByRole("button", { name: "False", exact: true }).click();
  await presenter.getByRole("button", { name: "Close answers" }).click();
  await presenter.getByRole("button", { name: "Reveal answer" }).click();
  await presenter.getByRole("button", { name: "Show Leaderboard" }).click();
  const rows = presenter.getByRole("list", { name: "Leaderboard" }).getByRole("listitem");
  await expect(rows).toHaveCount(2);

  // Ad Hoc mode: the Host reads the question aloud, the Players vote, the Host marks the correct answer afterwards.
  await presenter.getByRole("button", { name: "Ad Hoc mode" }).click();
  await expect(presenter.getByTestId("question-text")).toHaveText("True/False 1");
  await expect(anna.getByRole("heading", { name: "True/False 1" })).toBeVisible();
  await anna.getByRole("button", { name: "True", exact: true }).click();
  await ben.getByRole("button", { name: "False", exact: true }).click();
  await expect(presenter.getByTestId("answered-count")).toContainText("2 answered");
  await presenter.getByRole("button", { name: "Close voting" }).click();
  await presenter.getByRole("button", { name: "True is correct" }).click();
  await expect(anna.getByTestId("result")).toHaveText("Correct!");
  await expect(ben.getByTestId("result")).toHaveText("Wrong");
  await expect(ben.getByTestId("points")).toHaveText("+0");
  await presenter.getByRole("button", { name: "Show Leaderboard" }).click();
  await expect(rows).toHaveCount(2);

  // Second Ad Hoc Question: now Ben is right.
  await presenter.getByRole("button", { name: "Next Ad Hoc Question" }).click();
  await expect(presenter.getByTestId("question-text")).toHaveText("True/False 2");
  await anna.getByRole("button", { name: "True", exact: true }).click();
  await ben.getByRole("button", { name: "False", exact: true }).click();
  await presenter.getByRole("button", { name: "Close voting" }).click();
  await presenter.getByRole("button", { name: "False is correct" }).click();
  await expect(ben.getByTestId("result")).toHaveText("Correct!");
  await expect(anna.getByTestId("result")).toHaveText("Wrong");
  await presenter.getByRole("button", { name: "Show Leaderboard" }).click();

  // The third slot is skipped: the Host leaves early and the Game finishes.
  await expect(presenter.getByRole("button", { name: "Next Ad Hoc Question" })).toBeVisible();
  await presenter.getByRole("button", { name: "Back to the Quiz" }).click();
  await expect(presenter.getByRole("button", { name: "Next Ad Hoc Question" })).toHaveCount(0);
  await presenter.getByRole("button", { name: "Finish Game" }).click();
  await expect(presenter.getByRole("region", { name: "Podium" })).toBeVisible();
  await expect(anna.getByRole("heading", { name: "Game over" })).toBeVisible();

  // Anna got the prepared Question and the first Ad Hoc right (2 x 500-1000 points); Ben only the second Ad Hoc.
  await presenter.getByRole("button", { name: "Reveal 2nd place" }).click();
  await presenter.getByRole("button", { name: "Reveal 1st place" }).click();
  const scoreOn = (place: number) => presenter.getByTestId(`podium-place-${place}`).locator(".score");
  await expect(scoreOn(1)).toBeVisible();
  const scores = [Number(await scoreOn(1).innerText()), Number(await scoreOn(2).innerText())];
  expect(scores[0]).toBeGreaterThan(scores[1]);
  expect(scores[0]).toBeGreaterThanOrEqual(1000); // two correct answers
  expect(scores[1]).toBeGreaterThanOrEqual(500);
  expect(scores[1]).toBeLessThanOrEqual(1000);
  await expect(anna.getByTestId("my-score")).toHaveText(String(scores[0]));
  await expect(ben.getByTestId("my-score")).toHaveText(String(scores[1]));

  for (const context of contexts) await context.close();
});
