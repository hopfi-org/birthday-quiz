import { QuizEditor } from "./host/QuizEditor.tsx";
import { QuizList } from "./host/QuizList.tsx";

export function HostEditor() {
  const quizId = location.pathname.split("/")[2];
  return (
    <main>
      <h1>Host editor</h1>
      {quizId ? <QuizEditor quizId={quizId} /> : <QuizList />}
    </main>
  );
}
