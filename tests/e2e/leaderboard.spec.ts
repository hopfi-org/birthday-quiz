import { devices, expect, test, type Page } from "@playwright/test";
import { addQuestion, createQuiz, joinUrlOf } from "./helpers/host.ts";

/** The `data-stage` of the Leaderboard read once, not polled: "before" and "after" while it animates, then "done". */
const stageNow = (presenter: Page) => presenter.getByRole("list", { name: "Leaderboard" }).evaluate((list) => (list as HTMLElement).dataset.stage);

test("the Leaderboard shows Movement, gained points and callouts, animates once, and the Player sees their Movement", async ({ browser }) => {
  const presenterContext = await browser.newContext({ ...devices["Desktop Chrome"] });
  const presenter = await presenterContext.newPage();
  await createQuiz(presenter, "Movement night", "cake1234");
  // Question 1 has the shortest time limit, so a late right answer is worth clearly less than a fast one in Question 2.
  await addQuestion(presenter, { text: "Who baked the cake?", options: ["Anna", "Ben"], correct: 0, seconds: 5 });
  await addQuestion(presenter, { text: "Who brought the balloons?", options: ["Anna", "Ben"], correct: 1 });
  await addQuestion(presenter, { text: "Who sang first?", options: ["Anna", "Ben"], correct: 0 });
  await presenter.getByRole("button", { name: "Start Game" }).click();
  await expect(presenter).toHaveURL(/\/present\/\w+$/);
  const gameId = presenter.url().split("/").pop()!;

  const phones: Page[] = [];
  for (let i = 0; i < 2; i++) {
    const phone = await (await browser.newContext({ ...devices["Pixel 7"] })).newPage();
    await phone.goto(joinUrlOf(presenter));
    await phone.getByRole("button", { name: "Join the Game" }).click();
    await expect(phone.getByTestId("my-alias")).toBeVisible();
    phones.push(phone);
  }
  const [late, climber] = phones;
  // The Alias name without its icon ("🎈 Captain Confetti" → "Captain Confetti").
  const nameOf = async (phone: Page) => (await phone.getByTestId("my-alias").innerText()).trim().replace(/^\S+\s/, "");
  const lateName = await nameOf(late);
  const climberName = await nameOf(climber);
  // Ten more Players who never answer: the beamer shows only the top 10 of the 12.
  for (let i = 0; i < 10; i++) expect((await presenter.request.post(`/api/games/${gameId}/players`, { data: {} })).ok()).toBe(true);
  await expect(presenter.getByTestId("player-count")).toHaveText("12");

  const board = presenter.getByRole("list", { name: "Leaderboard" });
  const rows = board.getByRole("listitem");
  const rowOf = (name: string) => rows.filter({ hasText: name });
  const press = (name: string) => presenter.getByRole("button", { name, exact: true }).click();

  // Question 1: only `late` is right, after 3.5 of 5 seconds (at most 650 points). First Leaderboard: ★, no callouts.
  await press("Show first Question");
  await late.waitForTimeout(3500);
  await late.getByRole("button", { name: "Anna" }).click();
  await press("Close answers");
  await press("Reveal answer");
  await expect(late.getByTestId("movement")).toHaveCount(0);
  await press("Show Leaderboard");
  await expect(board).toHaveAttribute("data-stage", "done");
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toContainText(lateName);
  await expect(rowOf(lateName).locator(".movement")).toHaveText("★");
  await expect(rowOf(lateName)).toHaveClass(/gold/);
  await expect(presenter.locator(".callout")).toHaveCount(0);

  // Question 2: only `climber` is right, at once, and overtakes `late`.
  await press("Next Question");
  await climber.getByRole("button", { name: "Ben" }).click();
  await press("Close answers");
  await press("Reveal answer");
  await expect(climber.getByTestId("result")).toHaveText("Correct!");
  await expect(climber.getByTestId("movement")).toHaveText("▲1");
  await expect(climber.getByTestId("rank")).toHaveText("1");
  await expect(late.getByTestId("movement")).toHaveText("▼1");

  // The Leaderboard opens in the previous order, then the rows move to the new one.
  await press("Show Leaderboard");
  await expect(board).toHaveAttribute("data-stage", "before");
  await expect(rows.first()).toContainText(lateName);
  await expect(board).toHaveAttribute("data-stage", "done", { timeout: 5000 });
  await expect(rows.first()).toContainText(climberName);
  await expect(rowOf(climberName).locator(".movement")).toHaveText("▲1");
  await expect(rowOf(lateName).locator(".movement")).toHaveText("▼1");
  await expect(rowOf(lateName).locator(".gained")).toHaveText("+0");
  await expect(presenter.getByTestId("callout-climber")).toContainText(climberName);
  await expect(presenter.getByTestId("callout-most-points")).toContainText(climberName);

  // A reload shows the end state at once: no replay.
  await presenter.reload();
  await board.waitFor();
  expect(await stageNow(presenter)).toBe("done");
  await expect(rows.first()).toContainText(climberName);

  // Under reduced motion the Leaderboard shows its end state at once.
  await presenter.emulateMedia({ reducedMotion: "reduce" });
  await press("Next Question");
  await press("Close answers");
  await press("Reveal answer");
  await press("Show Leaderboard");
  await board.waitFor();
  expect(await stageNow(presenter)).toBe("done");

  await presenterContext.close();
  for (const phone of phones) await phone.context().close();
});
