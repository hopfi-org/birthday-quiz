import { devices, expect, test } from "@playwright/test";
import { createQuizWithQuestion } from "./helpers/host.ts";

test("a Player joins with the Join Code at /play, without the QR code", async ({ browser }) => {
  const presenterContext = await browser.newContext({ ...devices["Desktop Chrome"], viewport: { width: 1920, height: 1080 } });
  const presenter = await presenterContext.newPage();
  await createQuizWithQuestion(presenter, "Code night", "cake1234");
  await presenter.getByRole("button", { name: "Start Game" }).click();
  await expect(presenter).toHaveURL(/\/present\/\w+$/);

  // The lobby shows all three ways to join: QR code, short address (no id) and Join Code.
  await expect(presenter.getByRole("img", { name: "QR code to join the Game" })).toBeVisible();
  const address = (await presenter.locator(".join-url").innerText()).trim();
  expect(address).toMatch(/\/play$/);
  const code = (await presenter.getByLabel("Game code").innerText()).trim();
  expect(code).toMatch(/^\d{6}$/);

  // It all fits a 1920x1080 beamer without scrolling (empty lobby).
  const overflow = await presenter.evaluate(() => ({
    x: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    y: document.documentElement.scrollHeight - document.documentElement.clientHeight,
  }));
  expect(overflow.x).toBeLessThanOrEqual(0);
  expect(overflow.y).toBeLessThanOrEqual(0);

  const phoneContext = await browser.newContext({ ...devices["Pixel 7"] });
  const phone = await phoneContext.newPage();
  await phone.goto(address);

  // A wrong code is explained and keeps the field.
  await phone.getByLabel("Game code").fill("000000");
  await phone.getByRole("button", { name: "Continue" }).click();
  await expect(phone.getByRole("alert")).toHaveText("No Game with this code");

  // The right code leads to the normal join form.
  await phone.getByLabel("Game code").fill(code);
  await phone.getByRole("button", { name: "Continue" }).click();
  await expect(phone).toHaveURL(/\/play\/\w+$/);
  await phone.getByRole("button", { name: "Join the Game" }).click();
  await expect(phone.getByTestId("my-alias")).toBeVisible();
  await expect(presenter.getByTestId("player-count")).toHaveText("1");
});

test("the code entry follows the browser language", async ({ browser }) => {
  const context = await browser.newContext({ ...devices["Pixel 7"], locale: "de-DE" });
  const phone = await context.newPage();
  await phone.goto("/play");
  await phone.getByLabel("Spielcode").fill("000000");
  await phone.getByRole("button", { name: "Weiter" }).click();
  await expect(phone.getByRole("alert")).toHaveText("Kein Spiel mit diesem Code");
});
