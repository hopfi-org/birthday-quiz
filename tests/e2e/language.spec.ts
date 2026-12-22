import { devices, expect, test } from "@playwright/test";
import { joinUrlOf } from "./helpers/host.ts";

// The default browser (and the phones below) speak English; only the Quiz's Language is German.
test("a German Quiz runs in German on the Host editor, Presenter Screen and an English phone", async ({ browser, page }) => {
  // Outside a Quiz the editor follows the browser: English, with a Language choice in Basics.
  await page.goto("/host");
  await page.getByRole("link", { name: "New Quiz" }).click();
  await expect(page.getByRole("heading", { name: "Step 1 of 4: Basics" })).toBeVisible();
  await page.getByLabel("Quiz title").fill("Annas Vierzigster");
  await page.getByLabel("Host password").fill("kuchen1234");
  await page.getByLabel("Language").selectOption("de");
  await page.getByRole("button", { name: "Create Quiz" }).click();

  // Inside the Quiz the editor is German, from the wizard's next step on.
  await expect(page.getByRole("heading", { name: "Schritt 2 von 4: Fragen" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Fragen (0)" })).toBeVisible();
  await page.getByRole("button", { name: "Frage hinzufügen" }).click();
  await page.getByLabel("Fragetext").fill("Wer hat den Kuchen gebacken?");
  await page.getByLabel("Option 1", { exact: true }).fill("Anna");
  await page.getByLabel("Option 2", { exact: true }).fill("Ben");
  await page.getByLabel("Option 1 ist richtig").check();
  await page.getByRole("button", { name: "Frage hinzufügen", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "Fragen (1)" })).toBeVisible();
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByRole("button", { name: "Vorerst überspringen" }).click();
  await expect(page.getByRole("region", { name: "Überblick" })).toContainText("1 Frage, 0 mit Bildern");
  await page.getByRole("button", { name: "Fertig, später starten" }).click();

  const editorUrl = page.url();
  await page.getByRole("button", { name: "Spiel starten" }).click();
  await expect(page).toHaveURL(/\/present\/\w+$/);
  await expect(page.getByText("Spieler (")).toBeVisible();
  const joinUrl = joinUrlOf(page);

  const phone = await (await browser.newContext({ ...devices["Pixel 7"], locale: "en-US" })).newPage();
  await phone.goto(joinUrl);
  await expect(phone.getByRole("button", { name: "Dem Spiel beitreten" })).toBeVisible();
  await phone.getByRole("button", { name: "Dem Spiel beitreten" }).click();
  await expect(phone.getByText("Warte, bis der Host startet…")).toBeVisible();
  // A built-in German Alias, not an English one.
  await expect(phone.getByTestId("my-alias")).not.toContainText(/Sneaky|Walrus|Penguin/);

  await page.getByRole("button", { name: "Erste Frage zeigen" }).click();
  await expect(page.getByTestId("question-text")).toHaveText("Wer hat den Kuchen gebacken?");
  await phone.getByRole("button", { name: "Anna" }).click();
  await expect(phone.getByText("Antwort gespeichert. Warte auf die anderen…")).toBeVisible();
  await expect(page.getByTestId("answered-count")).toContainText("1 geantwortet");

  await page.getByRole("button", { name: "Antworten schließen" }).click();
  await page.getByRole("button", { name: "Antwort aufdecken" }).click();
  await expect(phone.getByTestId("result")).toHaveText("Richtig!");
  await expect(page.getByText("✓ Richtig")).toBeVisible();
  await page.getByRole("button", { name: "Rangliste zeigen" }).click();
  await page.getByRole("button", { name: "Spiel beenden" }).click();
  await expect(page.getByRole("region", { name: "Siegertreppchen" })).toBeVisible();
  await expect(page.getByRole("button", { name: "1. Platz aufdecken" })).toBeAttached();
  await expect(phone.getByRole("heading", { name: "Spiel vorbei" })).toBeVisible();
  await expect(phone.getByText("Du hast gewonnen! 🏆")).toBeVisible();

  // Switching the Quiz to English changes the editor at once, and does not touch the finished German Game.
  await page.goto(editorUrl);
  await page.getByRole("tab", { name: "Einstellungen" }).click();
  await page.getByLabel("Sprache").selectOption("en");
  await expect(page.getByTestId("language-status")).toHaveText("Saved ✓");
  await page.getByRole("tab", { name: "Questions" }).click();
  await expect(page.getByRole("heading", { name: "Questions (1)" })).toBeVisible();
  await phone.reload();
  await expect(phone.getByRole("heading", { name: "Spiel vorbei" })).toBeVisible();
});
