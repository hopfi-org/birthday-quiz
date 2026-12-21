import { devices, expect, test } from "@playwright/test";
import { createQuizWithQuestion } from "./helpers/host.ts";

test("3 phones join a Game from the QR code and all appear on the Presenter Screen with distinct Aliases", async ({
  browser,
}) => {
  // Presenter: desktop. The Host prepares a Quiz and starts a Game, which opens the Presenter Screen.
  const presenterContext = await browser.newContext({ ...devices["Desktop Chrome"] });
  const presenter = await presenterContext.newPage();
  await createQuizWithQuestion(presenter, "Anna's 40th", "cake1234");
  await presenter.getByRole("button", { name: "Start Game" }).click();
  await expect(presenter).toHaveURL(/\/present\/\w+$/);
  await expect(presenter.getByRole("heading", { name: "Anna's 40th" })).toBeVisible();
  await expect(presenter.getByTestId("player-count")).toHaveText("0");

  // The QR code is shown, and the address it stands for is shown next to it.
  const qr = presenter.getByRole("img", { name: "QR code to join the Game" });
  await expect(qr).toBeVisible();
  await expect.poll(() => qr.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  const joinUrl = (await presenter.locator(".join-url").innerText()).trim();
  expect(joinUrl).toMatch(/\/play\/\w+$/);

  // Three mobile phones "scan" it by opening the address.
  const phones = await Promise.all(
    [0, 1, 2].map(async () => {
      const context = await browser.newContext({ ...devices["Pixel 7"] });
      const page = await context.newPage();
      await page.goto(joinUrl);
      return { context, page };
    }),
  );
  const aliases: string[] = [];
  for (const [i, { page }] of phones.entries()) {
    if (i === 2) await page.getByLabel("We're a couple or group on one phone").check();
    await page.getByRole("button", { name: "Join the Game" }).click();
    await expect(page.getByTestId("my-alias")).toBeVisible();
    aliases.push((await page.getByTestId("my-alias").innerText()).trim());
  }

  expect(new Set(aliases).size).toBe(3);

  // The lobby on the Presenter Screen filled up live, without a reload.
  await expect(presenter.getByTestId("player-count")).toHaveText("3");
  const listed = presenter.getByRole("list", { name: "Players" }).getByRole("listitem");
  await expect(listed).toHaveCount(3);
  for (const alias of aliases) await expect(listed.filter({ hasText: alias.split(" ").slice(1).join(" ") })).toHaveCount(1);
  await expect(listed.nth(2)).toContainText("Team");

  // A reload on a phone keeps its Alias.
  await phones[0].page.reload();
  await expect(phones[0].page.getByTestId("my-alias")).toHaveText(aliases[0]);

  // A phone that joins later shows up too, with a fresh Alias.
  const late = await browser.newContext({ ...devices["Pixel 7"] });
  const latePage = await late.newPage();
  await latePage.goto(joinUrl);
  await latePage.getByRole("button", { name: "Join the Game" }).click();
  await expect(latePage.getByTestId("my-alias")).toBeVisible();
  await expect(presenter.getByTestId("player-count")).toHaveText("4");
  expect(aliases).not.toContain((await latePage.getByTestId("my-alias").innerText()).trim());

  for (const context of [presenterContext, late, ...phones.map((p) => p.context)]) await context.close();
});

test("the Presenter Screen asks for the Host password in a browser that has not logged in", async ({ browser, page }) => {
  await createQuizWithQuestion(page, "Locked party", "cake1234");
  const quizId = page.url().split("/host/")[1];
  await page.getByRole("button", { name: "Start Game" }).click();
  await expect(page).toHaveURL(/\/present\/\w+$/);
  const url = page.url();

  const stranger = await browser.newContext();
  const strangerPage = await stranger.newPage();
  await strangerPage.goto(url);
  await expect(strangerPage.getByRole("heading", { name: "Host password" })).toBeVisible();
  await expect(strangerPage.getByRole("img", { name: "QR code to join the Game" })).toHaveCount(0);
  await strangerPage.getByLabel("Password").fill("cake1234");
  await strangerPage.getByRole("button", { name: "Open" }).click();
  await expect(strangerPage.getByRole("img", { name: "QR code to join the Game" })).toBeVisible();
  await stranger.close();

  // A browser holding a stale Host token (for example from before the database was replaced) is asked again, too.
  const stale = await browser.newContext();
  await stale.addInitScript((id) => localStorage.setItem(`host-token:${id}`, "stale-token"), quizId);
  const stalePage = await stale.newPage();
  await stalePage.goto(url);
  await expect(stalePage.getByRole("heading", { name: "Host password" })).toBeVisible();
  await expect(stalePage.getByRole("img", { name: "QR code to join the Game" })).toHaveCount(0);
  await stale.close();
});
