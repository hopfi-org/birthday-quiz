import { devices, expect, test, type Browser, type Page } from "@playwright/test";
import { addQuestion, createQuiz, createQuizWithQuestion, joinUrlOf } from "./helpers/host.ts";

/**
 * Starts a Game of the Quiz that `setupQuiz` prepares (by default "Who baked the cake?" Anna (correct) / Ben) and opens
 * its join page on a phone, by default a Pixel 7. `join()` presses the join button and waits for the Alias.
 */
async function startGame(
  browser: Browser,
  { setupQuiz = (page: Page) => createQuizWithQuestion(page, "Header night", "cake1234"), phoneViewport = devices["Pixel 7"].viewport } = {},
) {
  const presenterContext = await browser.newContext({ ...devices["Desktop Chrome"] });
  const presenter = await presenterContext.newPage();
  await setupQuiz(presenter);
  await presenter.getByRole("button", { name: "Start Game" }).click();
  await expect(presenter).toHaveURL(/\/present\/\w+$/);
  const phoneContext = await browser.newContext({ ...devices["Pixel 7"], viewport: phoneViewport });
  const phone = await phoneContext.newPage();
  await phone.goto(joinUrlOf(presenter));
  const join = async () => {
    await phone.getByRole("button", { name: "Join the Game" }).click();
    await expect(phone.getByTestId("my-alias")).toBeVisible();
  };
  const close = async () => {
    await presenterContext.close();
    await phoneContext.close();
  };
  return { presenter, phone, join, close };
}

/** The persistent header of the Player View: the Player's Alias with its icon, and their current Score. */
async function expectHeader(phone: Page, alias: string, score: string) {
  const header = phone.getByRole("banner");
  await expect(header.getByTestId("header-alias")).toHaveText(alias);
  await expect(header.getByTestId("header-score")).toHaveText(score);
}

test("the header shows the Player's Alias, icon and current Score on every screen after joining", async ({ browser }) => {
  const { presenter, phone, join, close } = await startGame(browser);
  await join();
  const alias = (await phone.getByTestId("my-alias").innerText()).trim(); // "<icon> <name>"

  await expectHeader(phone, alias, "0");

  await presenter.getByRole("button", { name: "Show first Question" }).click();
  await phone.getByRole("button", { name: "Anna" }).click();
  await expect(phone.getByTestId("locked")).toBeVisible();
  await expectHeader(phone, alias, "0");

  await presenter.getByRole("button", { name: "Close answers" }).click();
  await presenter.getByRole("button", { name: "Reveal answer" }).click();
  await expect(phone.getByTestId("result")).toHaveText("Correct!");
  const points = (await phone.getByTestId("points").innerText()).replace("+", "");
  expect(Number(points)).toBeGreaterThan(0);
  await expectHeader(phone, alias, points);

  await presenter.getByRole("button", { name: "Show Leaderboard" }).click();
  await presenter.getByRole("button", { name: "Finish Game" }).click();
  await expect(phone.getByRole("heading", { name: "Game over" })).toBeVisible();
  await expectHeader(phone, alias, points);

  await close();
});

test("the chosen answer tile is clearly marked, the others are not", async ({ browser }) => {
  const { presenter, phone, join, close } = await startGame(browser);
  await join();
  await presenter.getByRole("button", { name: "Show first Question" }).click();
  const anna = phone.getByRole("button", { name: "Anna" });
  const ben = phone.getByRole("button", { name: "Ben" });
  await expect(anna).toHaveAttribute("aria-pressed", "false");
  await expect(anna.getByText("Your answer")).toHaveCount(0);

  await anna.click();
  await expect(anna).toHaveAttribute("aria-pressed", "true");
  await expect(anna.getByText("Your answer")).toBeVisible();
  await expect(ben).toHaveAttribute("aria-pressed", "false");
  await expect(ben.getByText("Your answer")).toHaveCount(0);

  await close();
});

test("the Player View is usable on a 360 px wide phone, from joining to Game over", async ({ browser }) => {
  const longOption = "Supercalifragilisticexpialidocious-Schwarzwälderkirschtorte";
  const { presenter, phone, join, close } = await startGame(browser, {
    setupQuiz: async (page) => {
      await createQuiz(page, "Narrow night", "cake1234");
      await addQuestion(page, { text: "Which cake did Anna bake for her fortieth birthday party?", options: [longOption, "Lemon", "Carrot", "Cheesecake"], correct: 0 });
    },
    phoneViewport: { width: 360, height: 740 },
  });
  const fitsWidth = async (step: string) => {
    const width = await phone.evaluate(() => document.documentElement.scrollWidth);
    expect(width, `${step} scrolls sideways`).toBeLessThanOrEqual(360);
  };

  await fitsWidth("join");
  await join();
  await fitsWidth("welcome");

  await presenter.getByRole("button", { name: "Show first Question" }).click();
  const tiles = phone.locator(".answer-buttons button");
  await expect(tiles).toHaveCount(4);
  await fitsWidth("question");
  for (const box of await Promise.all((await tiles.all()).map((tile) => tile.boundingBox())))
    expect(box!.height).toBeGreaterThanOrEqual(48);
  await phone.getByRole("button", { name: longOption }).click();
  await expect(phone.getByText("Your answer")).toBeVisible();
  await fitsWidth("answer chosen");

  await presenter.getByRole("button", { name: "Close answers" }).click();
  await presenter.getByRole("button", { name: "Reveal answer" }).click();
  await expect(phone.getByTestId("result")).toHaveText("Correct!");
  await fitsWidth("result");

  await presenter.getByRole("button", { name: "Show Leaderboard" }).click();
  await presenter.getByRole("button", { name: "Finish Game" }).click();
  await expect(phone.getByRole("heading", { name: "Game over" })).toBeVisible();
  await fitsWidth("Game over");
  await expect(phone.getByRole("banner")).toBeInViewport();

  await close();
});
