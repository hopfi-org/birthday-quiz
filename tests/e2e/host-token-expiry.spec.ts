import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { devices, expect, test } from "@playwright/test";
import { AppProcess } from "./helpers/app-process.ts";
import { createQuizWithQuestion } from "./helpers/host.ts";

test("after the Host token has expired the editor asks for the Host password again", async ({ browser }) => {
  const dataDir = mkdtempSync(join(tmpdir(), "birthday-quiz-e2e-"));
  const app = await AppProcess.create(dataDir);
  await app.start({ HOST_TOKEN_TIMEOUT_MINUTES: "30" });
  const context = await browser.newContext({ ...devices["Desktop Chrome"], baseURL: app.url });
  try {
    const page = await context.newPage();
    await createQuizWithQuestion(page, "Expiry night", "cake1234");
    const editorUrl = page.url();

    // Make the token look idle for an hour, then restart so the app notices (and deletes it).
    await app.stop();
    const db = new DatabaseSync(join(dataDir, "quiz.db"));
    db.prepare("UPDATE host_sessions SET last_used_at = last_used_at - 60 * 60 * 1000").run();
    db.close();
    await app.start({ HOST_TOKEN_TIMEOUT_MINUTES: "30" });

    await page.goto(editorUrl);
    await expect(page.getByRole("heading", { name: "Host password" })).toBeVisible();
    await page.getByLabel("Password").fill("cake1234");
    await page.getByRole("button", { name: "Open" }).click();
    await expect(page.getByRole("heading", { name: /Questions \(1\)/ })).toBeVisible();
  } finally {
    await context.close();
    await app.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
