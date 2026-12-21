import { useState } from "preact/hooks";
import { api, type QuestionData } from "../../api.ts";
import { QuestionForm } from "./QuestionForm.tsx";

interface Props {
  question: QuestionData;
  quizId: string;
  token: string;
  run: <T>(call: (token: string) => Promise<T>) => Promise<T | undefined>;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (by: -1 | 1) => void;
  onChange: (question: QuestionData) => void;
  onDelete: () => void;
}

export function QuestionCard({ question, quizId, run, canMoveUp, canMoveDown, onMove, onChange, onDelete }: Props) {
  const [editing, setEditing] = useState(false);

  async function upload(file: File) {
    const updated = await run((t) => api.uploadImage(quizId, t, question.id, file));
    if (updated) onChange(updated);
  }

  if (editing)
    return (
      <QuestionForm
        initial={question}
        submitLabel="Save Question"
        onCancel={() => setEditing(false)}
        onSubmit={async (input) => {
          const updated = await run((t) => api.updateQuestion(quizId, t, question.id, input));
          if (updated) {
            onChange(updated);
            setEditing(false);
          }
        }}
      />
    );

  return (
    <article class="question">
      {question.imageUrl && <img src={question.imageUrl} alt="Background of this Question" class="thumb" />}
      <h3>{question.text}</h3>
      <ul>
        {question.options.map((o, i) => (
          <li key={i}>
            {o} {i === question.correctIndex && <strong>(correct)</strong>}
          </li>
        ))}
      </ul>
      <p>Time limit: {question.timeLimitSeconds} s</p>
      <label>
        Background image
        <input
          type="file"
          accept="image/*"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) void upload(file);
            e.currentTarget.value = "";
          }}
        />
      </label>
      {question.imageUrl && (
        <button
          onClick={async () => {
            const ok = await run((t) => api.deleteImage(quizId, t, question.id).then(() => true));
            if (ok) onChange({ ...question, imageUrl: null });
          }}
        >
          Remove image
        </button>
      )}
      <div class="actions">
        <button onClick={() => setEditing(true)}>Edit</button>
        <button disabled={!canMoveUp} onClick={() => onMove(-1)} aria-label="Move up">
          ↑
        </button>
        <button disabled={!canMoveDown} onClick={() => onMove(1)} aria-label="Move down">
          ↓
        </button>
        <button
          onClick={async () => {
            if (!confirm("Delete this Question?")) return;
            const ok = await run((t) => api.deleteQuestion(quizId, t, question.id).then(() => true));
            if (ok) onDelete();
          }}
        >
          Delete
        </button>
      </div>
    </article>
  );
}
