import { devices, expect, test } from "@playwright/test";

const readTick = async (page: import("@playwright/test").Page) =>
  Number(await page.getByTestId("live-value").innerText());

test("Presenter Screen (desktop) and Player Views (mobile) all see the pushed value", async ({ browser }) => {
  const presenter = await browser.newContext({ ...devices["Desktop Chrome"] });
  const presenterPage = await presenter.newPage();
  await presenterPage.goto("/present");
  await expect(presenterPage.getByRole("heading", { name: "Presenter Screen" })).toBeVisible();

  const players = await Promise.all(
    [1, 2].map(async () => {
      const ctx = await browser.newContext({ ...devices["Pixel 7"] });
      const page = await ctx.newPage();
      await page.goto("/play");
      await expect(page.getByRole("heading", { name: "Player View" })).toBeVisible();
      return page;
    }),
  );

  for (const page of [presenterPage, ...players]) {
    await expect(page.getByTestId("live-value")).toHaveText(/^\d+$/);
    const first = await readTick(page);
    await expect.poll(() => readTick(page)).toBeGreaterThan(first);
  }
  await presenter.close();
});

test("Host editor view renders", async ({ page }) => {
  await page.goto("/host");
  await expect(page.getByRole("heading", { name: "Host editor" })).toBeVisible();
});
