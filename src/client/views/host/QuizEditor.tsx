import { useEffect, useState } from "preact/hooks";
import { ApiError, api, forgetToken, getToken, type QuizData } from "../../api.ts";
import { HostLogin } from "./HostLogin.tsx";
import { AliasEditor } from "./AliasEditor.tsx";
import { QuestionCard } from "./QuestionCard.tsx";
import { QuestionForm } from "./QuestionForm.tsx";

export function QuizEditor({ quizId }: { quizId: string }) {
  const [token, setToken] = useState(getToken(quizId));
  const [quiz, setQuiz] = useState<QuizData | null>(null);
  const [title, setTitle] = useState("");
  const [adHocCount, setAdHocCount] = useState(0);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);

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
      setAdHocCount(loaded.adHocCount);
    }
  }

  useEffect(() => {
    if (token) void load();
  }, [token]);

  if (!token) return <HostLogin quizId={quizId} onLogin={setToken} />;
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

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await run((t) => api.setAdHocCount(quizId, t, adHocCount));
        }}
      >
        <label>
          Ad Hoc Questions (true/false, read aloud by you during the Game)
          <input
            type="number"
            min={0}
            max={20}
            value={adHocCount}
            onInput={(e) => setAdHocCount(Number(e.currentTarget.value))}
            required
          />
        </label>
        <button type="submit">Save Ad Hoc count</button>
      </form>

      <AliasEditor
        aliases={quiz.aliases}
        expectedPlayers={quiz.expectedPlayers}
        onSaveAliases={async (aliases) => {
          const saved = await run((t) => api.setAliases(quizId, t, aliases));
          if (saved) setQuiz((q) => q && { ...q, aliases: saved });
          return !!saved;
        }}
        onSaveExpected={async (count) => {
          const saved = await run((t) => api.setExpectedPlayers(quizId, t, count));
          if (saved) setQuiz((q) => q && { ...q, expectedPlayers: count });
        }}
      />

      <section>
        <h2>Run it</h2>
        <button
          disabled={quiz.questions.length === 0 || starting}
          onClick={async () => {
            setStarting(true);
            const game = await run((t) => api.startGame(quizId, t));
            if (game) location.assign(`/present/${game.id}`);
            else setStarting(false);
          }}
        >
          Start Game
        </button>
        {quiz.questions.length === 0 && <p class="hint">Add at least one Question first.</p>}
        <p class="hint">Starting a Game copies the Quiz. Later edits do not change a running Game.</p>
      </section>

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
