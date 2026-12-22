import { useState } from "preact/hooks";
import { api } from "../../api.ts";
import { useT } from "../../i18n.tsx";
import type { Editor } from "./editor.ts";
import { QuestionsPanel } from "./QuestionsPanel.tsx";
import { QuizSummary } from "./QuizSummary.tsx";
import { AliasesPanel } from "./AliasEditor.tsx";

/** The wizard steps after Basics (which creates the Quiz, see NewQuiz). */
export type WizardStep = "questions" | "aliases" | "review";
export const WIZARD_STEPS: WizardStep[] = ["questions", "aliases", "review"];
const TOTAL_STEPS = WIZARD_STEPS.length + 1;

/** Where the Host is in the wizard (1 = Basics), and the heading naming the step. */
export function WizardHeader({ step }: { step: number }) {
  const t = useT();
  return (
    <>
      <ol class="wizard-progress" aria-label={t.wizardProgress}>
        {t.wizardSteps.map((name, i) => (
          <li key={name} aria-current={i + 1 === step ? "step" : undefined} class={i + 1 < step ? "done" : ""}>
            {name}
          </li>
        ))}
      </ol>
      <h2>{t.stepOf(step, TOTAL_STEPS, t.wizardSteps[step - 1])}</h2>
    </>
  );
}

/** Steps 2 to 4 of creating a Quiz: Questions and Aliases (both skippable), then Review & start. */
export function Wizard({ editor, step, onStep, onFinish }: { editor: Editor; step: WizardStep; onStep: (step: WizardStep) => void; onFinish: () => void }) {
  const t = useT();
  const index = WIZARD_STEPS.indexOf(step);
  const { quiz } = editor;
  // Nothing entered on this step yet: moving on is skipping it, to be filled in later.
  const empty = step === "questions" ? quiz.questions.length === 0 : quiz.aliases.length === 0;
  const back = index > 0 && (
    <button type="button" onClick={() => onStep(WIZARD_STEPS[index - 1])}>
      {t.back}
    </button>
  );
  return (
    <section class="wizard">
      <WizardHeader step={index + 2} />
      {step === "questions" && <QuestionsPanel editor={editor} />}
      {step === "aliases" && <AliasesPanel editor={editor} />}
      {step === "review" && <QuizSummary quiz={quiz} />}
      <nav class="wizard-nav">
        {back}
        {step === "review" ? (
          <>
            <StartGameButton editor={editor} label={t.startGameNow} />
            <button type="button" onClick={onFinish}>
              {t.finishLater}
            </button>
          </>
        ) : (
          <>
            <button type="button" class={empty ? "" : "primary"} onClick={() => onStep(WIZARD_STEPS[index + 1])}>
              {empty ? t.skip : t.next}
            </button>
            {empty && <span class="hint">{t.skipHint}</span>}
          </>
        )}
      </nav>
    </section>
  );
}

/** Starts a Game from the Quiz and opens its Presenter Screen; needs at least one Question. */
export function StartGameButton({ editor, label }: { editor: Editor; label: string }) {
  const [starting, setStarting] = useState(false);
  return (
    <button
      type="button"
      class="primary"
      disabled={editor.quiz.questions.length === 0 || starting}
      onClick={async () => {
        setStarting(true);
        const game = await editor.run((t) => api.startGame(editor.quizId, t));
        if (game) location.assign(`/present/${game.id}`);
        else setStarting(false);
      }}
    >
      {label}
    </button>
  );
}
