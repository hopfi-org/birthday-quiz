import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import { addQuestion, createQuiz, joinUrlOf } from "./helpers/host.ts";

/** The letter and fill colour of an answer option's badge. */
async function badgeOf(option: Locator): Promise<{ letter: string; colour: string }> {
  const badge = option.locator(".badge");
  return { letter: (await badge.innerText()).trim(), colour: await badge.evaluate((el) => getComputedStyle(el).backgroundColor) };
}

test("answer options carry the same letter and colour badge on the Presenter Screen and the Player View", async ({ browser }) => {
  const presenterContext = await browser.newContext({ ...devices["Desktop Chrome"] });
  const presenter = await presenterContext.newPage();
  await createQuiz(presenter, "Badge night", "cake1234");
  await addQuestion(presenter, { text: "Which cake?", options: ["Lemon", "Chocolate", "Carrot"], correct: 1 });
  await presenter.getByRole("button", { name: "Start Game" }).click();
  await expect(presenter).toHaveURL(/\/present\/\w+$/);

  const phoneContext = await browser.newContext({ ...devices["Pixel 7"] });
  const phone = await phoneContext.newPage();
  await phone.goto(joinUrlOf(presenter));
  await phone.getByRole("button", { name: "Join the Game" }).click();
  await expect(phone.getByTestId("my-alias")).toBeVisible();
  await presenter.getByRole("button", { name: "Show first Question" }).click();
  await expect(presenter.getByTestId("question-text")).toHaveText("Which cake?");

  const tiles = presenter.getByRole("list", { name: "Answer options" }).getByRole("listitem");
  const badges = [];
  for (const [i, option] of ["Lemon", "Chocolate", "Carrot"].entries()) {
    const onBeamer = await badgeOf(tiles.nth(i));
    const onPhone = await badgeOf(phone.getByRole("button", { name: option }));
    expect(onBeamer).toEqual(onPhone);
    badges.push(onBeamer);
  }
  expect(badges.map((b) => b.letter)).toEqual(["A", "B", "C"]);
  expect(new Set(badges.map((b) => b.colour)).size).toBe(3);

  await presenterContext.close();
  await phoneContext.close();
});

/** Relative luminance (WCAG) of the page background, 0 = black, 1 = white. */
async function backgroundLuminance(page: Page): Promise<number> {
  const colour = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const [r, g, b] = colour.match(/[\d.]+/g)!.slice(0, 3).map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test("the Host editor is light, the Player View and the Presenter Screen are dark", async ({ page }) => {
  await page.goto("/host");
  await expect(page.getByRole("heading", { name: "Host editor" })).toBeVisible();
  expect(await backgroundLuminance(page)).toBeGreaterThan(0.6);

  await page.goto("/play");
  await expect(page.getByRole("heading", { name: "Player View" })).toBeVisible();
  expect(await backgroundLuminance(page)).toBeLessThan(0.05);

  await page.goto("/present");
  await expect(page.getByRole("heading", { name: "Presenter Screen" })).toBeVisible();
  expect(await backgroundLuminance(page)).toBeLessThan(0.05);
});

test("keyboard focus shows a clear ring on every view", async ({ page }) => {
  for (const path of ["/host", "/play", "/present"]) {
    await page.goto(path);
    await page.getByRole("heading", { level: 1 }).waitFor();
    await page.keyboard.press("Tab");
    const ring = await page.evaluate(() => {
      const style = getComputedStyle(document.activeElement!);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth), colour: style.outlineColor, pageBackground: getComputedStyle(document.body).backgroundColor };
    });
    expect(ring.style, path).toBe("solid");
    expect(ring.width, path).toBeGreaterThanOrEqual(3);
    expect(ring.colour, path).not.toBe(ring.pageBackground);
  }
});

test("prefers-reduced-motion turns transitions off", async ({ page }) => {
  const buttonTransition = () =>
    page.getByRole("button", { name: "Create Quiz" }).evaluate((el) => getComputedStyle(el).transitionDuration);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/host/new");
  expect((await buttonTransition()).split(",").some((d) => parseFloat(d) > 0)).toBe(true);

  await page.emulateMedia({ reducedMotion: "reduce" });
  expect((await buttonTransition()).split(",").every((d) => parseFloat(d) === 0)).toBe(true);
});
