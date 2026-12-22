import { devices, expect, test } from "@playwright/test";
import { createQuizWithQuestion, joinUrlOf } from "./helpers/host.ts";

test("Aliases authored in the editor are used by joining Players before any built-in name", async ({ browser, page }) => {
  await createQuizWithQuestion(page, "Anna's 40th", "cake1234");

  await page.getByRole("tab", { name: "Aliases" }).click();
  await page.getByLabel("Expected Players").fill("3");
  await page.getByLabel("Expected Players").blur();
  await expect(page.getByTestId("alias-count")).toContainText("0 of 3");

  for (const [name, icon] of [
    ["Tipsy Aunt Berta", "🍷"],
    ["Captain Cake", "🎂"],
  ]) {
    await page.getByLabel("Alias name").fill(name);
    await page.getByRole("button", { name: `Use icon ${icon}` }).click();
    await page.getByRole("button", { name: "Add Alias", exact: true }).click();
    await expect(page.getByRole("list", { name: "Aliases" })).toContainText(name);
  }
  await expect(page.getByTestId("alias-count")).toContainText("2 of 3");

  // The authored Aliases survive a reload.
  await page.reload();
  await expect(page.getByRole("list", { name: "Aliases" }).getByRole("listitem")).toHaveCount(2);

  await page.getByRole("button", { name: "Start Game" }).click();
  await expect(page).toHaveURL(/\/present\/\w+$/);
  const joinUrl = joinUrlOf(page);

  const joined: string[] = [];
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ ...devices["Pixel 7"] });
    const phone = await context.newPage();
    await phone.goto(joinUrl);
    await phone.getByRole("button", { name: "Join the Game" }).click();
    await expect(phone.getByTestId("my-alias")).toBeVisible();
    joined.push((await phone.getByTestId("my-alias").innerText()).trim());
    await context.close();
  }

  // Each of the first two Players got one authored Alias (with its icon); the third got a built-in name.
  expect(joined.slice(0, 2).sort()).toEqual(expect.arrayContaining([expect.stringContaining("Captain Cake"), expect.stringContaining("Tipsy Aunt Berta")]));
  expect(joined[2]).not.toMatch(/Captain Cake|Tipsy Aunt Berta/);
});

test("An Alias Set is added to the Host's own Aliases, skipping names the Quiz already has", async ({ page }) => {
  await createQuizWithQuestion(page, "Sepp's 60th", "kaese123");

  await page.getByRole("tab", { name: "Aliases" }).click();
  await page.getByLabel("Alias name").fill("goißa peter");
  await page.getByRole("button", { name: "Add Alias", exact: true }).click();
  const rows = page.getByRole("list", { name: "Aliases" }).getByRole("listitem");
  await expect(rows).toHaveCount(1);

  await page.getByLabel("Alias Set").selectOption({ label: "Allgäu" });
  await page.getByRole("button", { name: "Add Alias Set" }).click();

  // The Host's own Alias stays first; the set's "Goißa Peter" is skipped as a duplicate, its other 39 follow.
  await expect(rows).toHaveCount(40);
  await expect(rows.first()).toContainText("goißa peter");
  await expect(rows.nth(1)).toContainText("🐄 Kuahglocka Schellerin");
  await expect(rows.last()).toContainText("☕ Kaffeekränzle Tante");
  await expect(rows.filter({ hasText: /Goißa Peter/ })).toHaveCount(0);

  // The copies are ordinary saved Aliases.
  await page.reload();
  await expect(rows).toHaveCount(40);
});
