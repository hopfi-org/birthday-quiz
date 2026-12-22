import type { Page } from "@playwright/test";

/** Adds a multiple-choice Question through the Host editor. */
export async function addQuestion(page: Page, q: { text: string; options: string[]; correct: number; seconds?: number }) {
  await page.getByRole("button", { name: "Add Question" }).click();
  await page.getByLabel("Question text").fill(q.text);
  for (const [i, option] of q.options.entries()) {
    if (i >= 2) await page.getByRole("button", { name: "Add option" }).click();
    await page.getByLabel(`Option ${i + 1}`, { exact: true }).fill(option);
  }
  await page.getByLabel(`Option ${q.correct + 1} is correct`).check();
  if (q.seconds) await page.getByLabel("Time limit (seconds)").fill(String(q.seconds));
  await page.getByRole("button", { name: "Add Question", exact: true }).last().click();
  // The form closes once the server has stored the Question: wait, so a following call starts from a settled page.
  await page.getByLabel("Question text").waitFor({ state: "detached" });
}

/** Adds a true/false Question through the Host editor. */
export async function addTrueFalseQuestion(page: Page, q: { text: string; correct: "True" | "False" }) {
  await page.getByRole("button", { name: "Add Question" }).click();
  await page.getByLabel("Question type").selectOption("true_false");
  await page.getByLabel("Question text").fill(q.text);
  await page.getByLabel(`${q.correct} is correct`).check();
  await page.getByRole("button", { name: "Add Question", exact: true }).last().click();
}

/**
 * Creates an empty Quiz through the creation wizard (Basics, then skipping Questions and Aliases, then "Finish,
 * start later"); leaves the page on the Questions tab of the Quiz editor.
 */
export async function createQuiz(page: Page, title: string, password: string) {
  await page.goto("/host");
  await page.getByRole("link", { name: "New Quiz" }).click();
  await page.getByLabel("Quiz title").fill(title);
  await page.getByLabel("Host password").fill(password);
  await page.getByRole("button", { name: "Create Quiz" }).click();
  await page.getByRole("heading", { name: "Step 2 of 4: Questions" }).waitFor();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.getByRole("heading", { name: "Step 3 of 4: Aliases" }).waitFor();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.getByRole("button", { name: "Finish, start later" }).click();
  await page.getByRole("tab", { name: "Questions", selected: true }).waitFor();
  await page.getByRole("heading", { name: /Questions \(0\)/ }).waitFor();
}

/** Creates a Quiz with one Question through the Host editor; leaves the page on the Quiz editor. */
export async function createQuizWithQuestion(page: Page, title: string, password: string) {
  await createQuiz(page, title, password);
  await addQuestion(page, { text: "Who baked the cake?", options: ["Anna", "Ben"], correct: 0 });
  await page.getByRole("heading", { name: /Questions \(1\)/ }).waitFor();
}

/** The address the QR code stands for (`/play/<id>`), derived from the Presenter Screen's own URL `/present/<id>`. */
export function joinUrlOf(presenter: Page): string {
  return presenter.url().replace("/present/", "/play/");
}
