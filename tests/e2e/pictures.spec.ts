import { expect, test, type Locator, type Page } from "@playwright/test";
import sharp from "sharp";
import { addQuestion, createQuiz } from "./helpers/host.ts";

const png = async (name: string, width: number, height: number, background: string) => ({
  name,
  mimeType: "image/png",
  buffer: await sharp({ create: { width, height, channels: 3, background } }).png().toBuffer(),
});

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Screen boxes of the prints (tilt included) and of everything that must stay readable on a slide. */
async function slideBoxes(slide: Locator): Promise<{ slide: Rect; prints: Rect[]; content: { what: string; box: Rect }[] }> {
  return slide.evaluate((el) => {
    const rect = (e: Element) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    };
    const readable = [...el.querySelectorAll(".hint, h1, .countdown, .choices li, .answered")];
    return {
      slide: rect(el),
      prints: [...el.querySelectorAll(".print")].map(rect),
      content: readable.map((e) => ({ what: e.textContent ?? "", box: rect(e) })),
    };
  });
}

const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Fails if any print covers text, timer or an answer option. Returns the prints relative to the slide (0..1). */
async function expectPrintsClear(slide: Locator, count: number) {
  const boxes = await slideBoxes(slide);
  expect(boxes.prints).toHaveLength(count);
  expect(boxes.content.length).toBeGreaterThan(3);
  for (const print of boxes.prints)
    for (const { what, box } of boxes.content) expect(intersects(print, box), `a print covers "${what}"`).toBe(false);
  const s = boxes.slide;
  return boxes.prints.map((p) => ({ x: (p.x - s.x) / s.width, y: (p.y - s.y) / s.height, w: p.width / s.width, h: p.height / s.height }));
}

function expectSameArrangement(actual: Awaited<ReturnType<typeof expectPrintsClear>>, expected: typeof actual) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((p, i) => {
    for (const key of ["x", "y", "w", "h"] as const) expect(Math.abs(p[key] - expected[i][key]), `print ${i} ${key}`).toBeLessThan(0.005);
  });
}

async function waitForPrints(page: Page, slide: Locator) {
  await expect
    .poll(() => slide.locator(".print").evaluateAll((imgs) => imgs.every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0)))
    .toBe(true);
  await page.evaluate(() => document.fonts.ready);
}

const LONG_TEXT =
  "Which of these places did the birthday girl visit on her very first long holiday abroad, the one she still talks about at every family dinner?";
const SIX_OPTIONS = ["Lisbon, Portugal", "Reykjavík, Iceland", "Kyoto, Japan", "Marrakesh, Morocco", "Valparaíso, Chile", "Tromsø, Norway"];

test("up to 4 Pictures, several at once, removed one by one; the preview keeps them clear of the text", async ({ page }) => {
  await createQuiz(page, "Photo night", "cake1234");
  await addQuestion(page, { text: LONG_TEXT, options: SIX_OPTIONS, correct: 2 });
  await page.getByRole("button", { name: "Edit" }).click();
  const preview = page.getByTestId("preview").getByTestId("slide");

  // 1 to 4 Pictures, portrait and landscape: every count is checked in the preview.
  const files = [
    await png("portrait.png", 900, 1200, "#c82864"),
    await png("landscape.png", 1600, 1000, "#2864c8"),
    await png("square.png", 800, 800, "#28c864"),
    await png("tall.png", 600, 1400, "#c8a028"),
  ];
  for (const [i, file] of files.entries()) {
    await page.getByLabel("Add Pictures").setInputFiles(file);
    await expect(page.getByRole("img", { name: `Picture ${i + 1} of this Question` })).toBeVisible();
    await waitForPrints(page, preview);
    await expectPrintsClear(preview, i + 1);
  }
  await expect(page.getByLabel("Add Pictures")).toBeDisabled();

  // Remove two individually, then pick three at once: two fit, the third is refused with a message.
  await page.getByRole("button", { name: "Remove Picture 4" }).click();
  await page.getByRole("button", { name: "Remove Picture 1" }).click();
  await expect(page.getByRole("img", { name: /^Picture \d of this Question$/ })).toHaveCount(2);
  await page.getByLabel("Add Pictures").setInputFiles([files[0], files[3], await png("extra.png", 640, 480, "#888888")]);
  await expect(page.getByRole("alert")).toHaveText("A Question can have at most 4 Pictures");
  await expect(page.getByRole("img", { name: /^Picture \d of this Question$/ })).toHaveCount(4);
  await waitForPrints(page, preview);
  await expectPrintsClear(preview, 4);
});

test("the Presenter Screen shows the photo-book layout of the preview, unmoved through the phases and after a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await createQuiz(page, "Photo night", "cake1234");
  await addQuestion(page, { text: LONG_TEXT, options: SIX_OPTIONS, correct: 2 });
  await page.getByRole("button", { name: "Edit" }).click();
  await page
    .getByLabel("Add Pictures")
    .setInputFiles([await png("a.png", 900, 1200, "#c82864"), await png("b.png", 1600, 1000, "#2864c8"), await png("c.png", 1200, 900, "#28c864")]);
  await expect(page.getByRole("img", { name: /^Picture \d of this Question$/ })).toHaveCount(3);
  const preview = page.getByTestId("preview").getByTestId("slide");
  await waitForPrints(page, preview);
  const previewed = await expectPrintsClear(preview, 3);
  await page.getByRole("button", { name: "Save Question" }).click();

  await page.getByRole("button", { name: "Start Game" }).click();
  await expect(page).toHaveURL(/\/present\/\w+$/);
  await page.getByRole("button", { name: "Show first Question" }).click();
  const slide = page.getByTestId("slide");
  await waitForPrints(page, slide);
  // The beamer slide is 16:9.
  const { slide: box } = await slideBoxes(slide);
  expect(box.width / box.height).toBeCloseTo(16 / 9, 2);
  const shown = await expectPrintsClear(slide, 3);
  expectSameArrangement(shown, previewed);

  for (const button of ["Close answers", "Reveal answer"]) {
    await page.getByRole("button", { name: button }).click();
    await waitForPrints(page, slide);
    expectSameArrangement(await expectPrintsClear(slide, 3), shown);
  }
  await expect(page.locator(".choices .correct")).toContainText("Kyoto, Japan");

  await page.reload();
  await waitForPrints(page, slide);
  expectSameArrangement(await expectPrintsClear(slide, 3), shown);

  // None on the Leaderboard.
  await page.getByRole("button", { name: "Show Leaderboard" }).click();
  await expect(page.getByRole("heading", { name: "Leaderboard" })).toBeVisible();
  await expect(page.locator(".print")).toHaveCount(0);
});

test("a new Question takes Pictures before it is saved; they are uploaded with it and keep the previewed layout", async ({ page }) => {
  await createQuiz(page, "Photo night", "cake1234");
  await page.getByRole("button", { name: "Add Question" }).click();
  await page.getByLabel("Question text").fill("Where was this taken?");
  await page.getByLabel("Option 1", { exact: true }).fill("Bonn");
  await page.getByLabel("Option 2", { exact: true }).fill("Köln");
  await page.getByLabel("Option 1 is correct").check();
  await page
    .getByLabel("Add Pictures")
    .setInputFiles([await png("a.png", 900, 1200, "#c82864"), await png("b.png", 1600, 1000, "#2864c8"), await png("c.png", 800, 800, "#28c864")]);
  await expect(page.getByRole("img", { name: /^Picture \d of this Question$/ })).toHaveCount(3);
  await page.getByRole("button", { name: "Remove Picture 3" }).click();
  await expect(page.getByRole("img", { name: /^Picture \d of this Question$/ })).toHaveCount(2);
  const preview = page.getByTestId("preview").getByTestId("slide");
  await waitForPrints(page, preview);
  const previewed = await expectPrintsClear(preview, 2);

  await page.getByRole("button", { name: "Add Question", exact: true }).last().click();
  const card = page.locator("article.question");
  await expect(card.getByRole("img", { name: /^Picture \d of this Question$/ })).toHaveCount(2);

  // After saving, the Question's form shows the same arrangement as before.
  await card.getByRole("button", { name: "Edit" }).click();
  await waitForPrints(page, preview);
  expectSameArrangement(await expectPrintsClear(preview, 2), previewed);
});
