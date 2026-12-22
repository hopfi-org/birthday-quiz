import { useEffect, useState } from "preact/hooks";
import { ApiError, api, forgetToken, getToken, type QuizData } from "../../api.ts";
import { type Language, useT } from "../../i18n.tsx";
import { AliasesPanel } from "./AliasEditor.tsx";
import type { Editor } from "./editor.ts";
import { HostLogin } from "./HostLogin.tsx";
import { QuestionsPanel } from "./QuestionsPanel.tsx";
import { QuizSettings } from "./QuizSettings.tsx";
import { StartGameButton, WIZARD_STEPS, Wizard, type WizardStep } from "./Wizard.tsx";

type Tab = "settings" | "questions" | "aliases";
const TABS: Tab[] = ["settings", "questions", "aliases"];
/** An existing Quiz opens on its Questions: what a Host edits most. */
const DEFAULT_TAB: Tab = "questions";

/** What the editor shows, kept in the address so a reload stays put: a wizard step, or a tab. */
type View = { step: WizardStep } | { tab: Tab };

function readView(): View {
  const params = new URLSearchParams(location.search);
  const step = params.get("step") as WizardStep;
  if (WIZARD_STEPS.includes(step)) return { step };
  const tab = params.get("tab") as Tab;
  return { tab: TABS.includes(tab) ? tab : DEFAULT_TAB };
}

const addressOf = (view: View) =>
  location.pathname + ("step" in view ? `?step=${view.step}` : view.tab === DEFAULT_TAB ? "" : `?tab=${view.tab}`);

/** The editor of one Quiz: the rest of the creation wizard right after Basics, otherwise tabs. */
export function QuizEditor({ quizId, onLanguage }: { quizId: string; onLanguage: (language: Language) => void }) {
  const t = useT();
  const [token, setToken] = useState(getToken(quizId));
  const [quiz, setQuiz] = useState<QuizData | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>(readView);

  useEffect(() => {
    const onPop = () => setView(readView());
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);

  /** Runs an API call with the Host token; asks for the password again when it is no longer valid. Throws on failure. */
  async function attempt<T>(call: (token: string) => Promise<T>): Promise<T> {
    try {
      return await call(token!);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        forgetToken(quizId);
        setToken(null);
      }
      throw err;
    }
  }

  async function run<T>(call: (token: string) => Promise<T>): Promise<T | undefined> {
    setError("");
    try {
      return await attempt(call);
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 401)) setError((err as Error).message);
    }
  }

  useEffect(() => {
    if (!token) return;
    void run((t) => api.getQuiz(quizId, t)).then((loaded) => {
      if (!loaded) return;
      setQuiz(loaded);
      onLanguage(loaded.language);
    });
  }, [token]);

  if (!token) return <HostLogin quizId={quizId} onLogin={setToken} />;
  if (!quiz) return <p>{error || t.loading}</p>;

  const editor: Editor = { quizId, quiz, run, attempt, update: (change) => setQuiz((q) => q && change(q)), onLanguage };
  const go = (next: View) => {
    history.pushState(null, "", addressOf(next));
    setView(next);
  };

  return (
    <>
      <p>
        <a href="/host">{t.allQuizzes}</a>
      </p>
      {"step" in view ? (
        <Wizard editor={editor} step={view.step} onStep={(step) => go({ step })} onFinish={() => go({ tab: DEFAULT_TAB })} />
      ) : (
        <Tabs editor={editor} tab={view.tab} onTab={(tab) => go({ tab })} />
      )}
      {error && <p role="alert" class="error">{error}</p>}
    </>
  );
}

/** Settings · Questions · Aliases, with Start Game in view above whichever tab is open. */
function Tabs({ editor, tab, onTab }: { editor: Editor; tab: Tab; onTab: (tab: Tab) => void }) {
  const t = useT();
  const names: Record<Tab, string> = { settings: t.settingsTab, questions: t.questionsTab, aliases: t.aliasesTab };
  // Arrow keys move between tabs, as in any tab list.
  const onKey = (e: KeyboardEvent) => {
    const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!by) return;
    const next = TABS[(TABS.indexOf(tab) + by + TABS.length) % TABS.length];
    onTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  return (
    <>
      <div class="start-bar">
        <StartGameButton editor={editor} label={t.startGame} />
        <span class="hint">{editor.quiz.questions.length === 0 ? t.addQuestionFirst : t.startHint}</span>
      </div>
      <div role="tablist" aria-label={t.editorSections} class="tabs" onKeyDown={onKey}>
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={id === tab}
            aria-controls={`panel-${id}`}
            tabIndex={id === tab ? 0 : -1}
            onClick={() => onTab(id)}
          >
            {names[id]}
          </button>
        ))}
      </div>
      <section role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} class="tab-panel">
        {tab === "settings" && <QuizSettings editor={editor} />}
        {tab === "questions" && <QuestionsPanel editor={editor} />}
        {tab === "aliases" && <AliasesPanel editor={editor} />}
      </section>
    </>
  );
}
