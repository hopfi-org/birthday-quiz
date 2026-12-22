import { useState } from "preact/hooks";
import { api, type QuizData } from "../../api.ts";
import { useT } from "../../i18n.tsx";
import { SaveStatus, useAutosave } from "./autosave.tsx";
import type { Editor } from "./editor.ts";
import { QuestionCard } from "./QuestionCard.tsx";
import { QuestionForm } from "./QuestionForm.tsx";

/** As on the server (MAX_AD_HOC_QUESTIONS). */
const MAX_AD_HOC = 20;

/** The Questions tab and wizard step: the prepared Questions, then the number of Ad Hoc Questions below them. */
export function QuestionsPanel({ editor }: { editor: Editor }) {
  const t = useT();
  const { quiz, quizId, run, update } = editor;
  const [adding, setAdding] = useState(false);

  const replaceQuestions = (questions: QuizData["questions"]) => update((q) => ({ ...q, questions }));
  const move = async (index: number, by: -1 | 1) => {
    const order = quiz.questions.map((q) => q.id);
    [order[index], order[index + by]] = [order[index + by], order[index]];
    const questions = await run((t) => api.reorder(quizId, t, order));
    if (questions) replaceQuestions(questions);
  };

  return (
    <>
      <h2>{t.questionsHeading(quiz.questions.length)}</h2>
      <ol class="questions">
        {quiz.questions.map((q, i) => (
          <li key={q.id}>
            <QuestionCard
              question={q}
              quizId={quizId}
              run={run}
              canMoveUp={i > 0}
              canMoveDown={i < quiz.questions.length - 1}
              onMove={(by) => move(i, by)}
              onChange={(updated) => replaceQuestions(quiz.questions.map((x) => (x.id === updated.id ? updated : x)))}
              onDelete={() => replaceQuestions(quiz.questions.filter((x) => x.id !== q.id))}
              position={i + 1}
              count={quiz.questions.length}
            />
          </li>
        ))}
      </ol>

      {adding ? (
        <section>
          <h3>{t.newQuestion}</h3>
          <QuestionForm
            submitLabel={t.addQuestion}
            position={quiz.questions.length + 1}
            count={quiz.questions.length + 1}
            onCancel={() => setAdding(false)}
            onSubmit={async (input, pending) => {
              let created = await run((t) => api.addQuestion(quizId, t, input));
              if (!created) return;
              // The Question exists now: its Pictures follow, one at a time in the order picked, with their seeds.
              for (const { file, seed } of pending) {
                const updated = await run((t) => api.addPicture(quizId, t, created!.id, file, seed));
                if (!updated) break;
                created = updated;
              }
              replaceQuestions([...quiz.questions, created]);
              setAdding(false);
            }}
          />
        </section>
      ) : (
        <button onClick={() => setAdding(true)}>{t.addQuestion}</button>
      )}

      <AdHocStepper editor={editor} />
    </>
  );
}

/** The number of Ad Hoc Questions: typed (saved on leaving the field) or stepped with − and + (saved at once). */
function AdHocStepper({ editor }: { editor: Editor }) {
  const t = useT();
  const { quiz, quizId, attempt, update } = editor;
  const [value, setValue] = useState(quiz.adHocCount);
  const [state, commit] = useAutosave();
  // The last count sent: the Quiz itself only changes once the server confirms, which may lag behind quick taps.
  const [sent, setSent] = useState(quiz.adHocCount);

  const save = (count: number) => {
    setValue(count);
    if (count === sent) return;
    setSent(count);
    void commit(async () => {
      const saved = await attempt((tok) => api.setAdHocCount(quizId, tok, count));
      update((q) => ({ ...q, adHocCount: saved.adHocCount }));
    }).then((ok) => {
      // A refused count was not saved: leaving the field again must try again.
      if (!ok) setSent(NaN);
    });
  };

  return (
    <section class="adhoc">
      <h3>{t.adHocQuestions}</h3>
      <div class="field stepper">
        <button type="button" aria-label={t.fewerAdHoc} disabled={value <= 0} onClick={() => save(Math.max(0, value - 1))}>
          −
        </button>
        <label>
          {t.adHocLabel}
          <input
            type="number"
            min={0}
            max={MAX_AD_HOC}
            value={value}
            onInput={(e) => setValue(Number(e.currentTarget.value))}
            onBlur={() => save(value)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
        </label>
        <button type="button" aria-label={t.moreAdHoc} disabled={value >= MAX_AD_HOC} onClick={() => save(Math.min(MAX_AD_HOC, value + 1))}>
          +
        </button>
        <SaveStatus state={state} testId="adhoc-status" />
      </div>
    </section>
  );
}
