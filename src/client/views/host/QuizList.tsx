import { useEffect, useState } from "preact/hooks";
import { api, type QuizSummary } from "../../api.ts";
import { useT } from "../../i18n.tsx";

export function QuizList() {
  const t = useT();
  const [quizzes, setQuizzes] = useState<QuizSummary[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.listQuizzes().then(setQuizzes, (e) => setError(e.message));
  }, []);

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
        <a href="/host/new" class="button primary">
          {t.newQuiz}
        </a>
      </section>
      {error && <p role="alert" class="error">{error}</p>}
    </>
  );
}
