import { useT } from "../i18n.tsx";
import { movement } from "../leaderboard.ts";

/**
 * A Player's Movement on the Leaderboard: ▲2 (rose), ▼1 (fell), — (unchanged), ★ (first Leaderboard). The Presenter
 * Screen and the Player View both draw it; base.css colours it. Screen readers hear the words, not the symbols.
 */
export function MovementBadge({ rank, previousRank, testId }: { rank: number; previousRank: number | null; testId?: string }) {
  const t = useT();
  const n = movement({ rank, previousRank });
  const [kind, symbol, label] =
    n === null ? ["new", "★", t.movementNew] : n > 0 ? ["up", `▲${n}`, t.movementUp(n)] : n < 0 ? ["down", `▼${-n}`, t.movementDown(-n)] : ["same", "—", t.movementSame];
  return (
    <span class={`movement movement-${kind}`} role="img" aria-label={label} data-testid={testId}>
      {symbol}
    </span>
  );
}
