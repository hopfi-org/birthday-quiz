import { devices, expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { createQuiz } from "./helpers/host.ts";

const png = (width: number, height: number, background: string) => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();

/** The Host token the Quiz editor stored, for setting up through the API. */
const hostToken = (page: Page, quizId: string) => page.evaluate((id) => localStorage.getItem(`host-token:${id}`)!, quizId);

test("the final screen reveals the Podium step by step over a Picture collage, and a reload keeps the step", async ({ browser }) => {
  const presenter = await (await browser.newContext({ ...devices["Desktop Chrome"] })).newPage();
  await createQuiz(presenter, "Podium night", "cake1234");
  const quizId = presenter.url().split("/host/")[1].split(/[/?]/)[0];
  const token = await hostToken(presenter, quizId);
  const auth = { authorization: `Bearer ${token}` };
  // One Question with two Pictures, one without: the collage holds the two.
  for (const [i, pictures] of [[[640, 480, "#c82864"], [480, 640, "#2864c8"]], []].entries()) {
    const question = await (
      await presenter.request.post(`/api/quizzes/${quizId}/questions`, { headers: auth, data: { text: `Question ${i + 1}?`, options: ["Anna", "Ben"], correctIndex: 0 } })
    ).json();
    for (const [w, h, colour] of pictures as [number, number, string][])
      expect((await presenter.request.post(`/api/quizzes/${quizId}/questions/${question.id}/pictures`, { headers: { ...auth, "content-type": "image/png" }, data: await png(w, h, colour) })).ok()).toBe(true);
  }
  await presenter.reload();
  await presenter.getByRole("button", { name: "Start Game" }).click();
  await expect(presenter).toHaveURL(/\/present\/\w+$/);
  const gameId = presenter.url().split("/").pop()!;

  // Five Players: the first three answer right one after another (1st, 2nd, 3rd), the last two wrong.
  const players: { token: string; alias: string }[] = [];
  for (let i = 0; i < 5; i++) {
    const joined = await (await presenter.request.post(`/api/games/${gameId}/players`, { data: {} })).json();
    players.push({ token: joined.token, alias: joined.player.alias });
  }
  // Ten more Players who never answer: with the two wrong ones, 12 below the Podium, of whom the beamer lists 10.
  for (let i = 0; i < 10; i++) expect((await presenter.request.post(`/api/games/${gameId}/players`, { data: {} })).ok()).toBe(true);
  const answer = (p: { token: string }, choiceIndex: number) =>
    presenter.request.post(`/api/games/${gameId}/answers`, { headers: { authorization: `Bearer ${p.token}` }, data: { choiceIndex } });
  const next = async (label: string) => {
    await expect(presenter.getByRole("button", { name: label, exact: true })).toBeAttached();
    await presenter.keyboard.press("Space");
  };

  await next("Show first Question");
  await expect(presenter.getByTestId("question-text")).toHaveText("Question 1?");
  for (const [i, p] of players.entries()) {
    expect((await answer(p, i < 3 ? 0 : 1)).ok()).toBe(true);
    await presenter.waitForTimeout(150);
  }
  for (const label of ["Close answers", "Reveal answer", "Show Leaderboard", "Next Question", "Close answers", "Reveal answer", "Show Leaderboard", "Finish Game"])
    await next(label);

  // The final screen: the collage behind an unrevealed Podium, everyone else below it.
  const podium = presenter.getByRole("region", { name: "Podium" });
  const place = (n: number) => podium.getByTestId(`podium-place-${n}`);
  await expect(podium).toBeVisible();
  await expect(presenter.locator(".collage .print")).toHaveCount(2);
  for (const n of [1, 2, 3]) await expect(place(n)).toHaveAttribute("data-revealed", "false");
  for (const p of players.slice(0, 3)) await expect(podium).not.toContainText(p.alias);
  const rest = presenter.getByRole("list", { name: "Leaderboard" }).getByRole("listitem");
  await expect(rest).toHaveCount(10);
  for (const p of players.slice(3)) await expect(rest.filter({ hasText: p.alias })).toHaveCount(1);
  for (const p of players.slice(0, 3)) await expect(rest.filter({ hasText: p.alias })).toHaveCount(0);

  // 3rd place first.
  await next("Reveal 3rd place");
  await expect(place(3)).toHaveAttribute("data-revealed", "true");
  await expect(place(3)).toContainText(players[2].alias);
  await expect(place(2)).toHaveAttribute("data-revealed", "false");

  // A reload (here with reduced motion) shows the same step, without animation.
  await presenter.emulateMedia({ reducedMotion: "reduce" });
  await presenter.reload();
  await expect(place(3)).toContainText(players[2].alias);
  await expect(place(2)).toHaveAttribute("data-revealed", "false");
  await expect(place(1)).toHaveAttribute("data-revealed", "false");

  // Still one step per press under reduced motion: 2nd, then the winner.
  await next("Reveal 2nd place");
  await expect(place(2)).toContainText(players[1].alias);
  await expect(place(1)).toHaveAttribute("data-revealed", "false");
  expect(await place(2).evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  // By mouse this time: on a 720px-high screen the long list reaches the Host controls, which must stay clickable.
  await presenter.getByRole("button", { name: "Reveal 1st place" }).click({ timeout: 5000 });
  await expect(place(1)).toContainText(players[0].alias);
  await expect(place(1)).toContainText("Winner");
  // Nothing is left to step through.
  await expect(presenter.locator(".host-controls button")).toHaveCount(0);
});

test("a Quiz without Pictures gets the plain backdrop behind the Podium", async ({ browser }) => {
  const presenter = await (await browser.newContext({ ...devices["Desktop Chrome"] })).newPage();
  await createQuiz(presenter, "Plain night", "cake1234");
  const quizId = presenter.url().split("/host/")[1].split(/[/?]/)[0];
  const auth = { authorization: `Bearer ${await hostToken(presenter, quizId)}` };
  await presenter.request.post(`/api/quizzes/${quizId}/questions`, { headers: auth, data: { text: "Question?", options: ["Anna", "Ben"], correctIndex: 0 } });
  await presenter.reload();
  await presenter.getByRole("button", { name: "Start Game" }).click();
  await expect(presenter).toHaveURL(/\/present\/\w+$/);
  const gameId = presenter.url().split("/").pop()!;
  const joined = await (await presenter.request.post(`/api/games/${gameId}/players`, { data: {} })).json();
  await expect(presenter.getByRole("button", { name: "Show first Question", exact: true })).toBeAttached();
  await presenter.keyboard.press("Space");
  await expect(presenter.getByTestId("question-text")).toBeVisible();
  await presenter.request.post(`/api/games/${gameId}/answers`, { headers: { authorization: `Bearer ${joined.token}` }, data: { choiceIndex: 0 } });
  for (const label of ["Close answers", "Reveal answer", "Show Leaderboard", "Finish Game"]) {
    await expect(presenter.getByRole("button", { name: label, exact: true })).toBeAttached();
    await presenter.keyboard.press("Space");
  }
  await expect(presenter.getByRole("region", { name: "Podium" })).toBeVisible();
  await expect(presenter.locator(".collage")).toHaveCount(0);
  await expect(presenter.getByRole("button", { name: "Reveal 1st place", exact: true })).toBeAttached();
});
