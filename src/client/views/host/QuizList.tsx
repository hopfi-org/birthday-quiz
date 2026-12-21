import { useEffect, useState } from "preact/hooks";
import { api, saveToken, type QuizSummary } from "../../api.ts";
import { browserLanguage, LANGUAGES, LANGUAGE_NAMES, type Language, useT } from "../../i18n.tsx";

export function QuizList() {
  const t = useT();
  const [quizzes, setQuizzes] = useState<QuizSummary[] | null>(null);
  const [title, setTitle] = useState("");
  const [password, setPassword] = useState("");
  const [language, setLanguage] = useState<Language>(browserLanguage());
  const [error, setError] = useState("");

  useEffect(() => {
    api.listQuizzes().then(setQuizzes, (e) => setError(e.message));
  }, []);

  async function create(e: Event) {
    e.preventDefault();
    setError("");
    try {
      const { id, token } = await api.createQuiz(title, password, language);
      saveToken(id, token);
      location.assign(`/host/${id}`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <section>
        <h2>{t.yourQuizzes}</h2>
        {quizzes === null ? (
          <p>{t.loading}</p>
        ) : quizzes.length === 0 ? (
          <p>{t.noQuizYet}</p>
        ) : (
          <ul>
            {quizzes.map((q) => (
              <li key={q.id}>
                <a href={`/host/${q.id}`}>{q.title}</a>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2>{t.createQuizHeading}</h2>
        <form onSubmit={create}>
          <label>
            {t.quizTitle}
            <input value={title} onInput={(e) => setTitle(e.currentTarget.value)} required maxLength={100} />
          </label>
          <label>
            {t.hostPassword}
            <input type="password" value={password} onInput={(e) => setPassword(e.currentTarget.value)} required minLength={4} />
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
          <p class="hint">{t.passwordHint}</p>
          <button type="submit">{t.createQuiz}</button>
        </form>
      </section>
      {error && <p role="alert" class="error">{error}</p>}
    </>
  );
}
