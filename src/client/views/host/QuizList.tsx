import { useEffect, useState } from "preact/hooks";
import { api, saveToken, type QuizSummary } from "../../api.ts";

export function QuizList() {
  const [quizzes, setQuizzes] = useState<QuizSummary[] | null>(null);
  const [title, setTitle] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api.listQuizzes().then(setQuizzes, (e) => setError(e.message));
  }, []);

  async function create(e: Event) {
    e.preventDefault();
    setError("");
    try {
      const { id, token } = await api.createQuiz(title, password);
      saveToken(id, token);
      location.assign(`/host/${id}`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <>
      <section>
        <h2>Your Quizzes</h2>
        {quizzes === null ? (
          <p>Loading…</p>
        ) : quizzes.length === 0 ? (
          <p>No Quiz yet. Create your first one below.</p>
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
        <h2>Create a Quiz</h2>
        <form onSubmit={create}>
          <label>
            Quiz title
            <input value={title} onInput={(e) => setTitle(e.currentTarget.value)} required maxLength={100} />
          </label>
          <label>
            Host password
            <input type="password" value={password} onInput={(e) => setPassword(e.currentTarget.value)} required minLength={4} />
          </label>
          <p class="hint">You need this password to edit the Quiz and to open the Presenter Screen.</p>
          <button type="submit">Create Quiz</button>
        </form>
      </section>
      {error && <p role="alert" class="error">{error}</p>}
    </>
  );
}
