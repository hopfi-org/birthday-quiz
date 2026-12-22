import type { QuizData } from "../../api.ts";
import { LANGUAGE_NAMES, useT } from "../../i18n.tsx";

/** What the Quiz holds, with non-blocking warnings: shown on Review & start and on the Settings tab. */
export function QuizSummary({ quiz }: { quiz: QuizData }) {
  const t = useT();
  const withPictures = quiz.questions.filter((q) => q.pictures.length > 0).length;
  const short = quiz.expectedPlayers - quiz.aliases.length;
  const warnings = [
    ...(quiz.questions.length === 0 ? [t.noQuestionsWarning] : []),
    ...(quiz.expectedPlayers > 0 && short > 0 ? [t.aliasesShortWarning(short)] : []),
  ];
  return (
    <section class="summary" aria-label={t.summary}>
      <h3>{t.summary}</h3>
      <dl>
        <dt>{t.quizTitle}</dt>
        <dd>{quiz.title}</dd>
        <dt>{t.language}</dt>
        <dd>{LANGUAGE_NAMES[quiz.language]}</dd>
        <dt>{t.questionsTab}</dt>
        <dd>{t.summaryQuestions(quiz.questions.length, withPictures)}</dd>
        <dt>{t.adHocQuestions}</dt>
        <dd>{t.summaryAdHoc(quiz.adHocCount)}</dd>
        <dt>{t.aliasesTab}</dt>
        <dd>{t.summaryAliases(quiz.aliases.length)}</dd>
      </dl>
      {warnings.length > 0 && (
        <ul class="warnings" aria-label={t.warnings}>
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
