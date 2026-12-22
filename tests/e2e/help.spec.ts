import { expect, test } from "@playwright/test";
import { createQuiz } from "./helpers/host.ts";

test("the Help link opens the Host guide in the editor's Language", async ({ page }) => {
  // Outside a Quiz the editor follows the browser (English here).
  await page.goto("/host");
  const link = page.getByRole("link", { name: "Help" });
  await expect(link).toHaveAttribute("href", "/help/en");
  const [guide] = await Promise.all([page.waitForEvent("popup"), link.click()]);
  await expect(guide.getByRole("heading", { level: 1, name: "Host guide" })).toBeVisible();
  // The screenshots load, and the guide is styled with the app's stylesheet.
  await guide.getByRole("img").first().scrollIntoViewIfNeeded();
  await expect.poll(() => guide.locator("img").first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  expect(await guide.locator("body").evaluate((b) => getComputedStyle(b).margin)).not.toBe("8px");

  // Inside a German Quiz the link points to the German guide, from every screen of the editor.
  await createQuiz(page, "Annas Vierzigster", "kuchen1234");
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Language").selectOption("de");
  await page.getByRole("tab", { name: "Fragen" }).click();
  await expect(page.getByRole("heading", { name: "Fragen (0)" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Hilfe" })).toHaveAttribute("href", "/help/de");
  const [german] = await Promise.all([page.waitForEvent("popup"), page.getByRole("link", { name: "Hilfe" }).click()]);
  await expect(german.getByRole("heading", { level: 1, name: "Host-Anleitung" })).toBeVisible();
  await german.getByRole("img").first().scrollIntoViewIfNeeded();
  await expect.poll(() => german.locator("img").first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  // Back on the list the editor follows the browser again.
  await page.goto("/host");
  await expect(page.getByRole("link", { name: "Help" })).toHaveAttribute("href", "/help/en");
});
