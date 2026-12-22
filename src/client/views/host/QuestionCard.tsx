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
  /** The Question's place in the Quiz, for the preview. */
  position: number;
  count: number;
}

export function QuestionCard({ question, quizId, run, canMoveUp, canMoveDown, onMove, onChange, onDelete, position, count }: Props) {
  const t = useT();
  const [editing, setEditing] = useState(false);

  if (editing)
    return (
      <QuestionForm
        initial={question}
        position={position}
        count={count}
        pictures={{
          pictures: question.pictures,
          onAdd: async (file) => {
            const updated = await run((t) => api.addPicture(quizId, t, question.id, file));
            if (updated) onChange(updated);
            return !!updated;
          },
          onRemove: async (pictureId) => {
            const ok = await run((t) => api.removePicture(quizId, t, question.id, pictureId).then(() => true));
            if (ok) onChange({ ...question, pictures: question.pictures.filter((p) => p.id !== pictureId) });
          },
        }}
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
      {question.pictures.length > 0 && (
        <ul class="picture-list">
          {question.pictures.map((p, i) => (
            <li key={p.id}>
              <img src={p.url} alt={t.pictureAlt(i + 1)} class="thumb" />
            </li>
          ))}
        </ul>
      )}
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
