import { useState } from "preact/hooks";
import type { QuestionData } from "../../api.ts";

type Input = Omit<QuestionData, "id" | "imageUrl">;

const DEFAULT_TIME_LIMIT_SECONDS = 20;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;

export function QuestionForm(props: {
  initial?: Input;
  submitLabel: string;
  onSubmit: (input: Input) => Promise<void>;
  onCancel?: () => void;
}) {
  const [kind, setKind] = useState<Input["kind"]>(props.initial?.kind ?? "multiple_choice");
  const [text, setText] = useState(props.initial?.text ?? "");
  // A true/false Question's options are fixed, so they are not kept as the multiple-choice options.
  const [options, setOptions] = useState(props.initial?.kind === "true_false" ? ["", ""] : (props.initial?.options ?? ["", ""]));
  const [correctIndex, setCorrectIndex] = useState(props.initial?.correctIndex ?? 0);
  const [timeLimitSeconds, setTimeLimitSeconds] = useState(props.initial?.timeLimitSeconds ?? DEFAULT_TIME_LIMIT_SECONDS);

  const setOption = (i: number, value: string) => setOptions(options.map((o, j) => (j === i ? value : o)));
  const removeOption = (i: number) => {
    setOptions(options.filter((_, j) => j !== i));
    setCorrectIndex(correctIndex === i ? 0 : correctIndex > i ? correctIndex - 1 : correctIndex);
  };

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        await props.onSubmit({ kind, text, options: kind === "true_false" ? ["True", "False"] : options, correctIndex, timeLimitSeconds });
      }}
    >
      <label>
        Question type
        <select
          value={kind}
          onChange={(e) => {
            setKind(e.currentTarget.value as Input["kind"]);
            setCorrectIndex(0);
          }}
        >
          <option value="multiple_choice">Multiple choice</option>
          <option value="true_false">True/false</option>
        </select>
      </label>
      <label>
        Question text
        <textarea value={text} onInput={(e) => setText(e.currentTarget.value)} required maxLength={300} rows={2} />
      </label>
      {kind === "true_false" ? (
        <fieldset>
          <legend>Correct answer</legend>
          {["True", "False"].map((label, i) => (
            <label class="check" key={label}>
              <input type="radio" name="correct-tf" checked={correctIndex === i} onChange={() => setCorrectIndex(i)} />
              {label} is correct
            </label>
          ))}
        </fieldset>
      ) : (
      <fieldset>
        <legend>Answer options (select the correct one)</legend>
        {options.map((option, i) => (
          <div class="option" key={i}>
            <input
              type="radio"
              name="correct"
              aria-label={`Option ${i + 1} is correct`}
              checked={correctIndex === i}
              onChange={() => setCorrectIndex(i)}
            />
            <input
              aria-label={`Option ${i + 1}`}
              value={option}
              onInput={(e) => setOption(i, e.currentTarget.value)}
              required
              maxLength={100}
            />
            {options.length > MIN_OPTIONS && (
              <button type="button" aria-label={`Remove option ${i + 1}`} onClick={() => removeOption(i)}>
                ✕
              </button>
            )}
          </div>
        ))}
        {options.length < MAX_OPTIONS && (
          <button type="button" onClick={() => setOptions([...options, ""])}>
            Add option
          </button>
        )}
      </fieldset>
      )}
      <label>
        Time limit (seconds)
        <input
          type="number"
          min={5}
          max={120}
          value={timeLimitSeconds}
          onInput={(e) => setTimeLimitSeconds(Number(e.currentTarget.value))}
          required
        />
      </label>
      <button type="submit">{props.submitLabel}</button>
      {props.onCancel && (
        <button type="button" onClick={props.onCancel}>
          Cancel
        </button>
      )}
    </form>
  );
}
