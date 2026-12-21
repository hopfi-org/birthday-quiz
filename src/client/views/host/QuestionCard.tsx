import { useState } from "preact/hooks";
import { api, type QuestionData } from "../../api.ts";
import { useT } from "../../i18n.tsx";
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
  const t = useT();
  const [editing, setEditing] = useState(false);

  async function upload(file: File) {
    const updated = await run((t) => api.uploadImage(quizId, t, question.id, file));
    if (updated) onChange(updated);
  }

  if (editing)
    return (
      <QuestionForm
        initial={question}
        submitLabel={t.saveQuestion}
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
      {question.imageUrl && <img src={question.imageUrl} alt={t.backgroundOfQuestion} class="thumb" />}
      <h3>{question.text}</h3>
      <ul>
        {question.options.map((o, i) => (
          <li key={i}>
            {question.kind === "true_false" ? (i === 0 ? t.trueLabel : t.falseLabel) : o}{" "}
            {i === question.correctIndex && <strong>{t.correctMarker}</strong>}
          </li>
        ))}
      </ul>
      <p>{t.timeLimit(question.timeLimitSeconds)}</p>
      <label>
        {t.backgroundImage}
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
          {t.removeImage}
        </button>
      )}
      <div class="actions">
        <button onClick={() => setEditing(true)}>{t.edit}</button>
        <button disabled={!canMoveUp} onClick={() => onMove(-1)} aria-label={t.moveUp}>
          ↑
        </button>
        <button disabled={!canMoveDown} onClick={() => onMove(1)} aria-label={t.moveDown}>
          ↓
        </button>
        <button
          onClick={async () => {
            if (!confirm(t.confirmDeleteQuestion)) return;
            const ok = await run((t) => api.deleteQuestion(quizId, t, question.id).then(() => true));
            if (ok) onDelete();
          }}
        >
          {t.delete}
        </button>
      </div>
    </article>
  );
}
