import { useState } from "preact/hooks";
import type { Language } from "../i18n.tsx";
import { browserLanguage, LanguageProvider, useT } from "../i18n.tsx";
import { QuizEditor } from "./host/QuizEditor.tsx";
import { NewQuiz } from "./host/NewQuiz.tsx";
import { QuizList } from "./host/QuizList.tsx";

export function HostEditor() {
  const segment = location.pathname.split("/")[2];
  // `/host/new` is step 1 of the creation wizard; Quiz ids are hex, so "new" is never one.
  const creating = segment === "new";
  const quizId = creating ? undefined : segment;
  // Outside a Quiz (list, create form, login) the editor follows the browser; inside one, the Quiz's Language.
  const [quizLanguage, setQuizLanguage] = useState<Language>();
  return (
    <LanguageProvider language={quizId ? quizLanguage : undefined}>
      <main>
        <Heading language={(quizId ? quizLanguage : undefined) ?? browserLanguage()} />
        {creating ? <NewQuiz /> : quizId ? <QuizEditor quizId={quizId} onLanguage={setQuizLanguage} /> : <QuizList />}
      </main>
    </LanguageProvider>
  );
}

/** The title, and the link to the Host guide in the same Language as the editor. */
function Heading({ language }: { language: Language }) {
  const t = useT();
  return (
    <header class="host-header">
      <h1>{t.hostEditor}</h1>
      <a href={`/help/${language}`} target="_blank" rel="noopener">{t.help}</a>
    </header>
  );
}
