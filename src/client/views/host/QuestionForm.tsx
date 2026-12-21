import { useState } from "preact/hooks";
import type { QuestionData } from "../../api.ts";
import { useT } from "../../i18n.tsx";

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
  const t = useT();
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
        {t.questionType}
        <select
          value={kind}
          onChange={(e) => {
            setKind(e.currentTarget.value as Input["kind"]);
            setCorrectIndex(0);
          }}
        >
          <option value="multiple_choice">{t.multipleChoice}</option>
          <option value="true_false">{t.trueFalse}</option>
        </select>
      </label>
      <label>
        {t.questionText}
        <textarea value={text} onInput={(e) => setText(e.currentTarget.value)} required maxLength={300} rows={2} />
      </label>
      {kind === "true_false" ? (
        <fieldset>
          <legend>{t.correctAnswer}</legend>
          {[t.trueLabel, t.falseLabel].map((label, i) => (
            <label class="check" key={i}>
              <input type="radio" name="correct-tf" checked={correctIndex === i} onChange={() => setCorrectIndex(i)} />
              {t.isCorrect(label)}
            </label>
          ))}
        </fieldset>
      ) : (
      <fieldset>
        <legend>{t.answerOptions}</legend>
        {options.map((option, i) => (
          <div class="option" key={i}>
            <input
              type="radio"
              name="correct"
              aria-label={t.optionIsCorrect(i + 1)}
              checked={correctIndex === i}
              onChange={() => setCorrectIndex(i)}
            />
            <input
              aria-label={t.option(i + 1)}
              value={option}
              onInput={(e) => setOption(i, e.currentTarget.value)}
              required
              maxLength={100}
            />
            {options.length > MIN_OPTIONS && (
              <button type="button" aria-label={t.removeOption(i + 1)} onClick={() => removeOption(i)}>
                ✕
              </button>
            )}
          </div>
        ))}
        {options.length < MAX_OPTIONS && (
          <button type="button" onClick={() => setOptions([...options, ""])}>
            {t.addOption}
          </button>
        )}
      </fieldset>
      )}
      <label>
        {t.timeLimitSeconds}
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
          {t.cancel}
        </button>
      )}
    </form>
  );
}
