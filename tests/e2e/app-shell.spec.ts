import { expect, test } from "@playwright/test";

test("Host editor view renders", async ({ page }) => {
  await page.goto("/host");
  await expect(page.getByRole("heading", { name: "Host editor" })).toBeVisible();
});

test("Presenter Screen and Player View explain what to do without a Game", async ({ page }) => {
  await page.goto("/present");
  await expect(page.getByRole("link", { name: "Host editor" })).toBeVisible();
  await page.goto("/play");
  await expect(page.getByText("Scan the QR code on the screen")).toBeVisible();
});
