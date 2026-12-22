import { useState } from "preact/hooks";
import type { PictureData, QuestionInput as Input } from "../../api.ts";
import { useT } from "../../i18n.tsx";
import { QuestionSlide } from "../QuestionSlide.tsx";

const DEFAULT_TIME_LIMIT_SECONDS = 20;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
/** As on the server (MAX_PICTURES_PER_QUESTION), which refuses a 5th Picture anyway. */
const MAX_PICTURES = 4;

/** Picture handling of a saved Question: each change is sent at once, apart from saving the form. */
export interface PictureControls {
  pictures: PictureData[];
  /** Uploads one file; false if the server refused it (the editor shows why). */
  onAdd: (file: File) => Promise<boolean>;
  onRemove: (pictureId: string) => Promise<void>;
}

export function QuestionForm(props: {
  initial?: Input;
  submitLabel: string;
  onSubmit: (input: Input) => Promise<void>;
  onCancel?: () => void;
  /** Absent for a new Question: Pictures can be added once it is saved. */
  pictures?: PictureControls;
  /** The Question's place in the Quiz, for the preview ("Question 2 of 5"). */
  position: number;
  count: number;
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
      <Pictures controls={props.pictures} />
      {/* Read-only and only for the eye: the form above already says everything it shows. */}
      <figure class="slide-preview" data-testid="preview">
        <figcaption>{t.presenterPreview}</figcaption>
        <div aria-hidden="true" data-theme="dark">
          <QuestionSlide
            hint={t.questionOf(props.position, props.count)}
            text={text}
            options={kind === "true_false" ? [t.trueLabel, t.falseLabel] : options}
            pictures={props.pictures?.pictures ?? []}
            timer={<p class="countdown">{timeLimitSeconds}s</p>}
            footer={<p class="answered">{t.answeredCount(0)}</p>}
          />
        </div>
      </figure>
      <button type="submit">{props.submitLabel}</button>
      {props.onCancel && (
        <button type="button" onClick={props.onCancel}>
          {t.cancel}
        </button>
      )}
    </form>
  );
}

/** The Pictures of a saved Question: thumbnails with a remove button each, and a multi-file upload up to the limit. */
function Pictures({ controls }: { controls?: PictureControls }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState("");
  if (!controls)
    return (
      <fieldset>
        <legend>{t.pictures}</legend>
        <p class="hint">{t.picturesAfterSave}</p>
      </fieldset>
    );
  const { pictures, onAdd, onRemove } = controls;

  async function add(files: File[]) {
    const room = MAX_PICTURES - pictures.length;
    setRefused(files.length > room ? t.tooManyPictures(MAX_PICTURES) : "");
    setBusy(true);
    // One at a time, in the order picked: that is the Pictures' order.
    for (const file of files.slice(0, room)) if (!(await onAdd(file))) break;
    setBusy(false);
  }

  return (
    <fieldset class="pictures">
      <legend>{t.pictures}</legend>
      <p class="hint">{t.picturesHint(MAX_PICTURES)}</p>
      <PictureThumbs pictures={pictures} onRemove={onRemove} />
      <label>
        {t.addPictures}
        <input
          type="file"
          accept="image/*"
          multiple
          disabled={busy || pictures.length >= MAX_PICTURES}
          onChange={(e) => {
            const files = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = "";
            if (files.length) void add(files);
          }}
        />
      </label>
      {busy && <p class="hint">{t.uploadingPictures}</p>}
      {refused && (
        <p role="alert" class="error">
          {refused}
        </p>
      )}
    </fieldset>
  );
}

/** Thumbnails of a Question's Pictures, in their order; with `onRemove`, each gets its own remove button. */
export function PictureThumbs({ pictures, onRemove }: { pictures: PictureData[]; onRemove?: (pictureId: string) => void }) {
  const t = useT();
  if (pictures.length === 0) return null;
  return (
    <ul class="picture-list">
      {pictures.map((p, i) => (
        <li key={p.id}>
          <img src={p.url} alt={t.pictureAlt(i + 1)} class="thumb" />
          {onRemove && (
            <button type="button" aria-label={t.removePicture(i + 1)} onClick={() => onRemove(p.id)}>
              ✕
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
