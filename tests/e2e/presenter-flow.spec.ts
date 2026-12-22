import { devices, expect, test, type Browser, type Page } from "@playwright/test";
import { createQuizWithQuestion, joinUrlOf } from "./helpers/host.ts";

/** A started Game of "Who baked the cake?" (Anna correct / Ben) with `adHoc` Ad Hoc slots, and one joined phone. */
async function startGame(page: Page, browser: Browser, adHoc = 0) {
  await createQuizWithQuestion(page, "Show night", "cake1234");
  if (adHoc) {
    await page.getByLabel(/Ad Hoc Questions/).fill(String(adHoc));
    await page.getByLabel(/Ad Hoc Questions/).blur();
    await expect(page.getByTestId("adhoc-status")).toHaveText("Saved ✓");
  }
  await page.getByRole("button", { name: "Start Game" }).click();
  await expect(page).toHaveURL(/\/present\/\w+$/);
  const phone = await (await browser.newContext({ ...devices["Pixel 7"] })).newPage();
  await phone.goto(joinUrlOf(page));
  await phone.getByRole("button", { name: "Join the Game" }).click();
  await expect(phone.getByTestId("my-alias")).toBeVisible();
  return phone;
}

test("the Host drives a whole Game by keyboard only, with the controls out of sight", async ({ browser }) => {
  const presenter = await (await browser.newContext({ ...devices["Desktop Chrome"] })).newPage();
  const phone = await startGame(presenter, browser, 1);
  // A fresh Presenter Screen, as the Host opens it on the beamer: nobody has moved the mouse over it.
  await presenter.goto(presenter.url());
  const bar = presenter.getByRole("contentinfo");
  await expect(presenter.getByTestId("player-count")).toHaveText("1");
  await expect(bar).toHaveAttribute("data-visible", "false");
  await expect(bar.getByRole("button", { name: /Show first Question/ })).toContainText("Space");

  const key = (k: string) => presenter.keyboard.press(k);
  await key("Space");
  await expect(presenter.getByTestId("question-text")).toHaveText("Who baked the cake?");
  await phone.getByRole("button", { name: "Anna" }).click();
  await key("ArrowRight");
  await expect(presenter.getByTestId("answered-count")).toContainText("answers closed");
  await key("PageDown"); // a presenter clicker
  await expect(presenter.getByText("✓ Correct")).toBeVisible();
  await key("Space");
  await expect(presenter.getByRole("list", { name: "Leaderboard" })).toBeVisible();

  // Ad Hoc mode: A enters it, T marks True as correct.
  await key("a");
  await expect(presenter.getByTestId("question-text")).toHaveText("True/False 1");
  await phone.getByRole("button", { name: "True", exact: true }).click();
  await key("Space");
  await expect(presenter.getByTestId("answered-count")).toContainText("answers closed");
  await key("Space"); // does nothing: the Host has to say which answer is correct
  await key("t");
  await expect(phone.getByTestId("result")).toHaveText("Correct!");
  await key("Space");
  await expect(presenter.getByRole("list", { name: "Leaderboard" })).toBeVisible();
  await key("q");
  await expect(presenter.getByText("Question 1 of 1")).toBeVisible();
  await expect(bar.getByRole("button", { name: /Finish Game/ })).toBeAttached();
  await key("Space");
  await expect(presenter.getByRole("region", { name: "Podium" })).toBeVisible();
  // The Podium is revealed by keyboard too: one place here, Anna's.
  await expect(bar.getByRole("button", { name: /Reveal 1st place/ })).toBeAttached();
  await key("Space");
  await expect(presenter.getByTestId("podium-place-1")).toHaveAttribute("data-revealed", "true");
  await expect(bar.getByRole("button")).toHaveCount(0);

  // The mouse never moved: the controls stayed hidden the whole Game.
  await expect(bar).toHaveAttribute("data-visible", "false");
  expect(await bar.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
  await presenter.context().close();
  await phone.context().close();
});

test("the Host controls appear on mouse movement and hide again after a few seconds idle", async ({ browser }) => {
  const presenter = await (await browser.newContext({ ...devices["Desktop Chrome"] })).newPage();
  const phone = await startGame(presenter, browser);
  await presenter.goto(presenter.url());
  const bar = presenter.getByRole("contentinfo");
  await expect(bar).toHaveAttribute("data-visible", "false");
  expect(await bar.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");

  await presenter.mouse.move(200, 200);
  await presenter.mouse.move(300, 250);
  await expect(bar).toHaveAttribute("data-visible", "true");
  await expect.poll(() => bar.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await expect(bar).toHaveAttribute("data-visible", "false", { timeout: 6000 });
  await expect.poll(() => bar.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");

  // A keyboard user who tabs to a button sees the bar without moving the mouse.
  while (!(await bar.getByRole("button").evaluate((el) => el === document.activeElement))) await presenter.keyboard.press("Tab");
  await expect.poll(() => bar.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  await presenter.context().close();
  await phone.context().close();
});

test("each joining Player's Alias pops in on the Lobby, but not under reduced motion", async ({ browser }) => {
  const presenter = await (await browser.newContext({ ...devices["Desktop Chrome"] })).newPage();
  const phone = await startGame(presenter, browser);
  const alias = presenter.getByRole("list", { name: "Players" }).getByRole("listitem").first();
  const animation = () => alias.evaluate((el) => getComputedStyle(el).animationName);
  await expect(alias).toBeVisible();
  expect(await animation()).toBe("pop-in");

  await presenter.emulateMedia({ reducedMotion: "reduce" });
  expect(await animation()).toBe("none");
  await presenter.context().close();
  await phone.context().close();
});
