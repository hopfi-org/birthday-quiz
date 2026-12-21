import { useState } from "preact/hooks";
import type { Language } from "../i18n.tsx";
import { LanguageProvider, useT } from "../i18n.tsx";
import { QuizEditor } from "./host/QuizEditor.tsx";
import { QuizList } from "./host/QuizList.tsx";

export function HostEditor() {
  const quizId = location.pathname.split("/")[2];
  // Outside a Quiz (list, create form, login) the editor follows the browser; inside one, the Quiz's Language.
  const [quizLanguage, setQuizLanguage] = useState<Language>();
  return (
    <LanguageProvider language={quizId ? quizLanguage : undefined}>
      <main>
        <Heading />
        {quizId ? <QuizEditor quizId={quizId} onLanguage={setQuizLanguage} /> : <QuizList />}
      </main>
    </LanguageProvider>
  );
}

function Heading() {
  return <h1>{useT().hostEditor}</h1>;
}
