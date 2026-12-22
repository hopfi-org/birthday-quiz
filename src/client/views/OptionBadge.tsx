/**
 * The letter + colour badge of an answer option (A, B, C, ...). The Presenter Screen and the Player View both draw it,
 * so guests can match the beamer and their phone at a glance. Hidden from screen readers: the option text says it all.
 */
export function OptionBadge({ index }: { index: number }) {
  return (
    <span class={`badge badge-${index + 1}`} aria-hidden="true">
      {String.fromCharCode(65 + index)}
    </span>
  );
}
