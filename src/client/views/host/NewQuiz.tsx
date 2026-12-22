import { useState } from "preact/hooks";
import { api, saveToken } from "../../api.ts";
import { browserLanguage, LANGUAGES, LANGUAGE_NAMES, type Language, useT } from "../../i18n.tsx";
import { WizardHeader } from "./Wizard.tsx";

/** Step 1 of creating a Quiz, Basics: title, Language and Host password. Creates the Quiz and goes on to step 2. */
export function NewQuiz() {
  const t = useT();
  const [title, setTitle] = useState("");
  const [password, setPassword] = useState("");
  const [language, setLanguage] = useState<Language>(browserLanguage());
  const [error, setError] = useState("");

  async function create(e: Event) {
    e.preventDefault();
    setError("");
    try {
      const { id, token } = await api.createQuiz(title, password, language);
      saveToken(id, token);
      location.assign(`/host/${id}?step=questions`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <p>
        <a href="/host">{t.allQuizzes}</a>
      </p>
      <section class="wizard">
        <WizardHeader step={1} />
        <form onSubmit={create}>
          <label>
            {t.quizTitle}
            <input value={title} onInput={(e) => setTitle(e.currentTarget.value)} required maxLength={100} />
          </label>
          <label>
            {t.language}
            <select value={language} onChange={(e) => setLanguage(e.currentTarget.value as Language)}>
              {LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {LANGUAGE_NAMES[l]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t.hostPassword}
            <input type="password" value={password} onInput={(e) => setPassword(e.currentTarget.value)} required minLength={4} />
          </label>
          <p class="hint">{t.passwordHint}</p>
          <button type="submit">{t.createQuiz}</button>
        </form>
        {error && <p role="alert" class="error">{error}</p>}
      </section>
    </>
  );
}
