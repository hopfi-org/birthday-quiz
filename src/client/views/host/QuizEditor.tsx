import { useEffect, useState } from "preact/hooks";
import { ApiError, api, forgetToken, getToken, type QuizData } from "../../api.ts";
import { LANGUAGES, LANGUAGE_NAMES, type Language, useT } from "../../i18n.tsx";
import { HostLogin } from "./HostLogin.tsx";
import { AliasEditor } from "./AliasEditor.tsx";
import { QuestionCard } from "./QuestionCard.tsx";
import { QuestionForm } from "./QuestionForm.tsx";

export function QuizEditor({ quizId, onLanguage }: { quizId: string; onLanguage: (language: Language) => void }) {
  const t = useT();
  const [token, setToken] = useState(getToken(quizId));
  const [quiz, setQuiz] = useState<QuizData | null>(null);
  const [title, setTitle] = useState("");
  const [adHocCount, setAdHocCount] = useState(0);
  const [language, setLanguage] = useState<Language>("en");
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
      setLanguage(loaded.language);
      onLanguage(loaded.language);
    }
  }

  useEffect(() => {
    if (token) void load();
  }, [token]);

  if (!token) return <HostLogin quizId={quizId} onLogin={setToken} />;
  if (!quiz) return <p>{error || t.loading}</p>;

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
        <a href="/host">{t.allQuizzes}</a>
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await run((t) => api.renameQuiz(quizId, t, title));
        }}
      >
        <label>
          {t.quizTitle}
          <input value={title} onInput={(e) => setTitle(e.currentTarget.value)} required maxLength={100} />
        </label>
        <button type="submit">{t.saveTitle}</button>
      </form>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const saved = await run((tok) => api.setLanguage(quizId, tok, language));
          // The editor switches to the new Language at once; Games already started keep theirs.
          if (saved) onLanguage(saved.language);
        }}
      >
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
        <button type="submit">{t.saveLanguage}</button>
      </form>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await run((t) => api.setAdHocCount(quizId, t, adHocCount));
        }}
      >
        <label>
          {t.adHocLabel}
          <input
            type="number"
            min={0}
            max={20}
            value={adHocCount}
            onInput={(e) => setAdHocCount(Number(e.currentTarget.value))}
            required
          />
        </label>
        <button type="submit">{t.saveAdHocCount}</button>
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
        <h2>{t.runIt}</h2>
        <button
          disabled={quiz.questions.length === 0 || starting}
          onClick={async () => {
            setStarting(true);
            const game = await run((t) => api.startGame(quizId, t));
            if (game) location.assign(`/present/${game.id}`);
            else setStarting(false);
          }}
        >
          {t.startGame}
        </button>
        {quiz.questions.length === 0 && <p class="hint">{t.addQuestionFirst}</p>}
        <p class="hint">{t.startHint}</p>
      </section>

      <h2>{t.questionsHeading(quiz.questions.length)}</h2>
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
      {error && <p role="alert" class="error">{error}</p>}
    </>
  );
}
