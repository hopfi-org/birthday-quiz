import { type Browser, chromium, type Page } from "@playwright/test";
import type { Metrics } from "./metrics.ts";

/** One real Presenter Screen in a browser, open for the whole Game, the way the beamer shows it. */
export class Presenter {
  private browser: Browser | undefined;
  private page: Page | undefined;
  private readonly metrics: Metrics;

  constructor(metrics: Metrics) {
    this.metrics = metrics;
  }

  async open(base: string, quizId: string, gameId: string, hostToken: string): Promise<void> {
    this.browser = await chromium.launch();
    const context = await this.browser.newContext({ viewport: { width: 1920, height: 1080 } });
    // The Presenter Screen opens with the Host token the editor would have stored.
    await context.addInitScript(([id, token]) => localStorage.setItem(`host-token:${id}`, token), [quizId, hostToken]);
    this.page = await context.newPage();
    this.page.on("pageerror", (error) => this.metrics.fail(`Presenter Screen: page error: ${error.message}`));
    this.page.on("console", (message) => {
      if (message.type() === "error") this.metrics.fail(`Presenter Screen: console error: ${message.text()}`);
    });
    await this.page.goto(`${base}/present/${gameId}`);
  }

  /** The finale must be on screen with every Podium place revealed. */
  async checkFinale(): Promise<void> {
    const page = this.page!;
    try {
      const podium = page.getByRole("region", { name: "Podium" });
      await podium.waitFor({ timeout: 10_000 });
      await page.waitForFunction(
        () => {
          const places = document.querySelectorAll('[data-testid^="podium-place-"][data-revealed]');
          // Every place is revealed, or left empty by a tie.
          return places.length > 0 && [...places].every((p) => p.getAttribute("data-revealed") === "true" || p.getAttribute("data-empty") === "true");
        },
        undefined,
        { timeout: 10_000 },
      );
    } catch (error) {
      this.metrics.fail(`Presenter Screen: the revealed Podium was not shown (${(error as Error).message.split("\n")[0]})`);
    }
  }

  async close(): Promise<void> {
    await this.browser?.close();
  }
}
