import { expect, test, type Page } from "@playwright/test";
import { addQuestion } from "./helpers/host.ts";

/** Step 1 of the wizard: Basics. Leaves the page on step 2. */
async function basics(page: Page, title: string, language: "en" | "de" = "en") {
  await page.goto("/host");
  await page.getByRole("link", { name: "New Quiz" }).click();
  await expect(page.getByRole("heading", { name: "Step 1 of 4: Basics" })).toBeVisible();
  await page.getByLabel("Quiz title").fill(title);
  await page.getByLabel("Host password").fill("cake1234");
  await page.getByLabel("Language").selectOption(language);
  await page.getByRole("button", { name: "Create Quiz" }).click();
}

test("a new Quiz goes through the wizard: Basics, Questions with Ad Hoc count, Aliases, Review; then starts", async ({ page }) => {
  await basics(page, "Anna's 40th");
  await expect(page.getByRole("heading", { name: "Step 2 of 4: Questions" })).toBeVisible();
  await addQuestion(page, { text: "Where was Anna born?", options: ["Bonn", "Köln"], correct: 1 });
  await expect(page.getByRole("heading", { name: "Questions (1)" })).toBeVisible();
  // The Ad Hoc count is a stepper below the Questions, saved at once.
  await page.getByRole("button", { name: "Add an Ad Hoc Question" }).click();
  await page.getByRole("button", { name: "Add an Ad Hoc Question" }).click();
  await expect(page.getByLabel(/Ad Hoc Questions/)).toHaveValue("2");
  await expect(page.getByTestId("adhoc-status")).toHaveText("Saved ✓");
  // A count the server refuses shows why; leaving the field again tries again (another request), not silently.
  const patches = () => page.waitForRequest((r) => r.method() === "PATCH" && r.url().includes("/api/quizzes/"));
  await page.getByLabel(/Ad Hoc Questions/).fill("25");
  await Promise.all([patches(), page.getByLabel(/Ad Hoc Questions/).blur()]);
  await expect(page.getByRole("alert")).toHaveText("The number of Ad Hoc Questions must be 0 to 20");
  await page.getByLabel(/Ad Hoc Questions/).focus();
  await Promise.all([patches(), page.getByLabel(/Ad Hoc Questions/).blur()]);
  await expect(page.getByRole("alert")).toHaveText("The number of Ad Hoc Questions must be 0 to 20");
  await page.getByLabel(/Ad Hoc Questions/).fill("2");
  await page.getByLabel(/Ad Hoc Questions/).blur();
  await expect(page.getByTestId("adhoc-status")).toHaveText("Saved ✓");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Next" }).click();

  await expect(page.getByRole("heading", { name: "Step 3 of 4: Aliases" })).toBeVisible();
  await page.getByLabel("Alias name").fill("Captain Cake");
  await page.getByRole("button", { name: "Add Alias", exact: true }).click();
  await expect(page.getByRole("list", { name: "Aliases" })).toContainText("Captain Cake");
  await page.getByRole("button", { name: "Next" }).click();

  await expect(page.getByRole("heading", { name: "Step 4 of 4: Review & start" })).toBeVisible();
  const summary = page.getByRole("region", { name: "Summary" });
  await expect(summary).toContainText("Anna's 40th");
  await expect(summary).toContainText("English");
  await expect(summary).toContainText("1 Question, 0 with Pictures");
  await expect(summary).toContainText("2 Ad Hoc Questions");
  await expect(summary).toContainText("1 authored, the rest from the built-in pool");
  await expect(page.getByRole("list", { name: "Warnings" })).toHaveCount(0);

  // Back keeps what was entered.
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("list", { name: "Aliases" })).toContainText("Captain Cake");
  await page.getByRole("button", { name: "Next" }).click();

  await page.getByRole("button", { name: "Start Game now" }).click();
  await expect(page).toHaveURL(/\/present\/\w+$/);
});

test("Questions and Aliases can be skipped; Review warns but lets the Host finish and start later", async ({ page }) => {
  await basics(page, "Quick setup");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page.getByRole("heading", { name: "Step 3 of 4: Aliases" })).toBeVisible();
  await page.getByRole("button", { name: "Skip for now" }).click();

  await expect(page.getByRole("heading", { name: "Step 4 of 4: Review & start" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Warnings" })).toContainText("No Questions yet");
  await expect(page.getByRole("button", { name: "Start Game now" })).toBeDisabled();
  await page.getByRole("button", { name: "Finish, start later" }).click();

  // The editor of an existing Quiz: tabs, with Start Game always in view.
  await expect(page.getByRole("tab", { name: "Questions" })).toHaveAttribute("aria-selected", "true");
  for (const tab of ["Settings", "Questions", "Aliases"]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.getByRole("tabpanel", { name: tab })).toBeVisible();
    await expect(page.getByRole("button", { name: "Start Game" })).toBeVisible();
  }
  // The Settings tab shows the same summary as Review.
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByRole("region", { name: "Summary" })).toContainText("0 Questions, 0 with Pictures");
});

test("settings save on their own when a field is left, show Saved, and show an error when saving fails", async ({ page }) => {
  await basics(page, "Old title");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.getByRole("button", { name: "Finish, start later" }).click();
  await page.getByRole("tab", { name: "Settings" }).click();
  for (const name of [/^Save title$/, /^Save language$/, /^Save Ad Hoc count$/, /^Save expected Players$/])
    await expect(page.getByRole("button", { name })).toHaveCount(0);

  await page.getByLabel("Quiz title").fill("New title");
  await page.getByLabel("Quiz title").blur();
  await expect(page.getByTestId("title-status")).toHaveText("Saved ✓");
  await page.reload();
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByLabel("Quiz title")).toHaveValue("New title");

  // An empty title is refused: the field says why and keeps what was typed.
  await page.getByLabel("Quiz title").fill("");
  await page.getByLabel("Quiz title").blur();
  await expect(page.getByRole("alert")).toHaveText("A title is required");
  await expect(page.getByTestId("title-status")).not.toHaveText("Saved ✓");

  // Language saves when chosen, and the editor switches at once.
  await page.getByLabel("Language").selectOption("de");
  await expect(page.getByRole("tab", { name: "Einstellungen" })).toBeVisible();
  await expect(page.getByTestId("language-status")).toHaveText("Gespeichert ✓");

  // Expected Players (Aliases tab) and the Ad Hoc count (Questions tab) save on leaving the field, too.
  await page.getByRole("tab", { name: "Aliase" }).click();
  await page.getByLabel("Erwartete Spieler").fill("5");
  await page.getByLabel("Erwartete Spieler").blur();
  await expect(page.getByTestId("alias-count")).toContainText("0 von 5");
  await page.getByRole("tab", { name: "Fragen" }).click();
  await page.getByLabel(/Ad-hoc-Fragen/).fill("4");
  await page.getByLabel(/Ad-hoc-Fragen/).blur();
  await expect(page.getByTestId("adhoc-status")).toHaveText("Gespeichert ✓");
  await page.reload();
  await expect(page.getByLabel(/Ad-hoc-Fragen/)).toHaveValue("4");
});
