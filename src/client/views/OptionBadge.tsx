/**
 * The letter + colour badge of an answer option (A, B, C, ...). The Presenter Screen and the Player View both draw it,
 * so Players can match the beamer and their phone at a glance. Hidden from screen readers: the option text says it all.
 * base.css colours `.badge-1` to `.badge-6`, one per answer option a Question can have (MAX_OPTIONS in QuestionForm).
 */
export function OptionBadge({ index }: { index: number }) {
  return (
    <span class={`badge badge-${index + 1}`} aria-hidden="true">
      {String.fromCharCode(65 + index)}
    </span>
  );
}
