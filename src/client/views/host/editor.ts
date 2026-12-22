import type { QuizData } from "../../api.ts";
import type { Language } from "../../i18n.tsx";

/** What every part of the Quiz editor (tabs and wizard steps) works with: the loaded Quiz and how to call the API. */
export interface Editor {
  quizId: string;
  quiz: QuizData;
  /** Runs an API call with the Host token; a failure shows below the editor and resolves undefined. */
  run: <T>(call: (token: string) => Promise<T>) => Promise<T | undefined>;
  /** Runs an API call with the Host token and throws on failure, for callers that show the error themselves. */
  attempt: <T>(call: (token: string) => Promise<T>) => Promise<T>;
  /** Replaces the loaded Quiz after a change the server confirmed. */
  update: (change: (quiz: QuizData) => QuizData) => void;
  /** Switches the editor to the Quiz's new Language. */
  onLanguage: (language: Language) => void;
}
