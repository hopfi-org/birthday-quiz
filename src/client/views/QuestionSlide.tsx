import type { ComponentChildren } from "preact";
import { arrangePictures, type PictureShape } from "../photo-book.ts";
import { useT } from "../i18n.tsx";
import { OptionBadge } from "./OptionBadge.tsx";

export interface SlidePicture extends PictureShape {
  url: string;
}

export interface SlideProps {
  /** "Question 2 of 10" or the like. */
  hint: string;
  text: string;
  options: string[];
  pictures: SlidePicture[];
  /** Set from the reveal on: the correct option is marked, the others step back. */
  correctIndex?: number;
  /** The timer, shown while answers are open. */
  timer?: ComponentChildren;
  /** The count of answers below the options. */
  footer?: ComponentChildren;
}

/**
 * A Question as the beamer shows it: a 16:9 stage with the text, timer and options in the content column and the
 * Pictures arranged around it photo-book style (photo-book.ts). The Presenter Screen and the Host's preview in the
 * Question form both draw this, so the preview matches the beamer. Sizes inside are in container units of the stage,
 * so a small preview is the beamer screen scaled down.
 */
export function QuestionSlide({ hint, text, options, pictures, correctIndex, timer, footer }: SlideProps) {
  const t = useT();
  const layout = arrangePictures(pictures);
  const box = (b: { left: number; top: number; width: number; height: number }) => ({
    left: `${b.left}%`,
    top: `${b.top}%`,
    width: `${b.width}%`,
    height: `${b.height}%`,
  });
  return (
    <div class="slide" data-testid="slide">
      {pictures.map((p, i) => (
        <img
          key={p.url}
          class="print"
          src={p.url}
          alt=""
          data-testid="print"
          style={{ ...box(layout.prints[i]), transform: `rotate(${layout.prints[i].rotate}deg)`, borderWidth: `${layout.border}cqw` }}
        />
      ))}
      <div class="slide-content" style={box(layout.content)}>
        <p class="hint">{hint}</p>
        <h1 data-testid="question-text">{text}</h1>
        {timer}
        <ol class="choices" aria-label={t.answerOptionsAria}>
          {options.map((option, i) => (
            <li key={i} class={correctIndex === i ? "correct" : correctIndex !== undefined ? "wrong" : ""}>
              <OptionBadge index={i} />
              <span>{option}</span>
              {correctIndex === i && <strong>{t.correctMark}</strong>}
            </li>
          ))}
        </ol>
        {footer}
      </div>
    </div>
  );
}
