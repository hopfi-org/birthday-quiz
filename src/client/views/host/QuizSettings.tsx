import { useState } from "preact/hooks";
import { api } from "../../api.ts";
import { LANGUAGES, LANGUAGE_NAMES, type Language, useT } from "../../i18n.tsx";
import { SaveStatus, useAutosave } from "./autosave.tsx";
import type { Editor } from "./editor.ts";
import { QuizSummary } from "./QuizSummary.tsx";

/** The Settings tab: title and Language, each saved on its own, and the summary of the Quiz. */
export function QuizSettings({ editor }: { editor: Editor }) {
  const t = useT();
  const { quiz, quizId, attempt, update, onLanguage } = editor;
  const [title, setTitle] = useState(quiz.title);
  const [titleState, commitTitle] = useAutosave();
  const [languageState, commitLanguage] = useAutosave();

  const saveTitle = () => {
    if (title === quiz.title) return;
    void commitTitle(async () => {
      const saved = await attempt((tok) => api.renameQuiz(quizId, tok, title));
      update((q) => ({ ...q, title: saved.title }));
    });
  };

  const saveLanguage = (language: Language) =>
    commitLanguage(async () => {
      const saved = await attempt((tok) => api.setLanguage(quizId, tok, language));
      update((q) => ({ ...q, language: saved.language }));
      // The editor switches to the new Language at once; Games already started keep theirs.
      onLanguage(saved.language);
    });

  return (
    <>
      <div class="field">
        <label>
          {t.quizTitle}
          <input
            value={title}
            onInput={(e) => setTitle(e.currentTarget.value)}
            onBlur={saveTitle}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            required
            maxLength={100}
          />
        </label>
        <SaveStatus state={titleState} testId="title-status" />
      </div>
      <div class="field">
        <label>
          {t.language}
          <select value={quiz.language} onChange={(e) => void saveLanguage(e.currentTarget.value as Language)}>
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {LANGUAGE_NAMES[l]}
              </option>
            ))}
          </select>
        </label>
        <SaveStatus state={languageState} testId="language-status" />
      </div>
      <QuizSummary quiz={quiz} />
    </>
  );
}
