import { useEffect, useState } from "preact/hooks";
import { ApiError, api, forgetToken, getToken, saveToken, type QuizData } from "../../api.ts";
import { QuestionCard } from "./QuestionCard.tsx";
import { QuestionForm } from "./QuestionForm.tsx";

export function QuizEditor({ quizId }: { quizId: string }) {
  const [token, setToken] = useState(getToken(quizId));
  const [quiz, setQuiz] = useState<QuizData | null>(null);
  const [title, setTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");

  /** Runs an API call with the Host token; asks for the password again when it is no longer valid. */
  async function run<T>(call: (token: string) => Promise<T>): Promise<T | undefined> {
    setError("");
    try {
      return await call(token!);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        forgetToken(quizId);
        setToken(null);
      } else setError((err as Error).message);
    }
  }

  async function load() {
    const loaded = await run((t) => api.getQuiz(quizId, t));
    if (loaded) {
      setQuiz(loaded);
      setTitle(loaded.title);
    }
  }

  useEffect(() => {
    if (token) void load();
  }, [token]);

  if (!token) return <Login quizId={quizId} onLogin={setToken} />;
  if (!quiz) return <p>{error || "Loading…"}</p>;

  const replaceQuestions = (questions: QuizData["questions"]) => setQuiz({ ...quiz, questions });
  const move = async (index: number, by: -1 | 1) => {
    const order = quiz.questions.map((q) => q.id);
    [order[index], order[index + by]] = [order[index + by], order[index]];
    const questions = await run((t) => api.reorder(quizId, t, order));
    if (questions) replaceQuestions(questions);
  };

  return (
    <>
      <p>
        <a href="/host">← All Quizzes</a>
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await run((t) => api.renameQuiz(quizId, t, title));
        }}
      >
        <label>
          Quiz title
          <input value={title} onInput={(e) => setTitle(e.currentTarget.value)} required maxLength={100} />
        </label>
        <button type="submit">Save title</button>
      </form>

      <h2>Questions ({quiz.questions.length})</h2>
      <ol class="questions">
        {quiz.questions.map((q, i) => (
          <li key={q.id}>
            <QuestionCard
              question={q}
              quizId={quizId}
              token={token}
              run={run}
              canMoveUp={i > 0}
              canMoveDown={i < quiz.questions.length - 1}
              onMove={(by) => move(i, by)}
              onChange={(updated) => replaceQuestions(quiz.questions.map((x) => (x.id === updated.id ? updated : x)))}
              onDelete={() => replaceQuestions(quiz.questions.filter((x) => x.id !== q.id))}
            />
          </li>
        ))}
      </ol>

      {adding ? (
        <section>
          <h3>New Question</h3>
          <QuestionForm
            submitLabel="Add Question"
            onCancel={() => setAdding(false)}
            onSubmit={async (input) => {
              const created = await run((t) => api.addQuestion(quizId, t, input));
              if (created) {
                replaceQuestions([...quiz.questions, created]);
                setAdding(false);
              }
            }}
          />
        </section>
      ) : (
        <button onClick={() => setAdding(true)}>Add Question</button>
      )}
      {error && <p role="alert" class="error">{error}</p>}
    </>
  );
}

function Login({ quizId, onLogin }: { quizId: string; onLogin: (token: string) => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const { token } = await api.login(quizId, password);
          saveToken(quizId, token);
          onLogin(token);
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <h2>Host password</h2>
      <label>
        Password
        <input type="password" value={password} onInput={(e) => setPassword(e.currentTarget.value)} required />
      </label>
      <button type="submit">Open Quiz</button>
      {error && <p role="alert" class="error">{error}</p>}
    </form>
  );
}
