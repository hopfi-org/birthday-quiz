import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { LeaderboardRow } from "../api.ts";
import { useT } from "../i18n.tsx";
import { callouts, LEADERBOARD_SIZE, movement, previousOrder, previousScore } from "../leaderboard.ts";
import { MovementBadge } from "./MovementBadge.tsx";

/**
 * Animation stages: "before" shows the previous order and Scores, "after" flies the gained points into the Scores,
 * counts them up and slides the rows to their new places; "done" is the end state (also on a reload and under
 * reduced motion). presenter.css times the CSS side to the same durations.
 */
type Stage = "before" | "after" | "done";
const HOLD_MS = 1000;
const MOVE_MS = 1200;

const MEDALS = ["gold", "silver", "bronze"];

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The Presenter Screen's Leaderboard: the top 10 with rank, Movement, Alias, points gained in the last Question and
 * Score, and the callouts below. `animate`: play the change from the previous Leaderboard once, on mount. `size`:
 * how many rows to show; `withCallouts`: false for the rows below the Podium.
 */
export function Leaderboard({
  rows,
  animate = false,
  size = LEADERBOARD_SIZE,
  withCallouts = true,
}: {
  rows: LeaderboardRow[];
  animate?: boolean;
  size?: number;
  withCallouts?: boolean;
}) {
  const t = useT();
  const [stage, setStage] = useState<Stage>(() => (animate && !reducedMotion() ? "before" : "done"));
  const list = useRef<HTMLOListElement>(null);
  const rowTopsBefore = useRef(new Map<string, number>());
  const top = rows.slice(0, size);
  const shown = stage === "before" ? previousOrder(top) : top;

  useEffect(() => {
    if (stage === "done") return;
    const timer = setTimeout(() => {
      if (stage === "before") {
        // Remember where each row stands, so the rows can slide from there to their new places.
        rowTopsBefore.current = new Map([...rowElements(list.current)].map((li) => [li.dataset.alias!, li.getBoundingClientRect().top]));
        setStage("after");
      } else setStage("done");
    }, stage === "before" ? HOLD_MS : MOVE_MS);
    return () => clearTimeout(timer);
  }, [stage]);

  // FLIP: put each row back where it stood, then let it transition to its new place.
  useLayoutEffect(() => {
    if (stage !== "after") return;
    const moved = [...rowElements(list.current)].flatMap((li) => {
      const from = rowTopsBefore.current.get(li.dataset.alias!);
      const dy = from === undefined ? 0 : from - li.getBoundingClientRect().top;
      if (!dy) return [];
      li.style.transition = "none";
      li.style.transform = `translateY(${dy}px)`;
      return [li];
    });
    void list.current?.offsetHeight; // apply the start positions before transitioning away from them
    for (const li of moved) {
      li.style.transition = "";
      li.style.transform = "";
    }
  }, [stage]);

  const { climber, mostPoints } = withCallouts ? callouts(rows) : {};
  return (
    <>
      <ol class="leaderboard" aria-label={t.leaderboard} data-stage={stage} ref={list}>
        {shown.map((r) => {
          const rank = stage === "before" ? r.previousRank : r.rank;
          const classes = [rank !== null && rank <= 3 ? MEDALS[rank - 1] : "", stage === "after" && (movement(r) ?? 0) > 0 ? "climbed" : ""];
          return (
            <li key={r.alias} data-alias={r.alias} data-rank={r.rank} class={classes.filter(Boolean).join(" ")}>
              <span class="rank">{rank ?? "–"}</span>
              <MovementBadge rank={r.rank} previousRank={r.previousRank} />
              <span class="row-alias">
                <span aria-hidden="true">{r.icon}</span> {r.alias}
                {r.isTeam && <span class="team">{t.team}</span>}
              </span>
              <span class={r.gained > 0 ? "gained" : "gained gained-none"}>
                +{r.gained}
                {stage === "after" && r.gained > 0 && (
                  <span class="fly" aria-hidden="true">
                    +{r.gained}
                  </span>
                )}
              </span>
              <span class="score">
                {stage === "before" ? previousScore(r) : stage === "after" ? <CountUp from={previousScore(r)} to={r.score} /> : r.score}
              </span>
            </li>
          );
        })}
      </ol>
      {stage === "done" && (climber || mostPoints) && (
        <div class="callouts">
          {climber && (
            <p class="callout" data-testid="callout-climber">
              <span class="callout-title">{t.biggestClimber}</span> <span aria-hidden="true">{climber.icon}</span> {climber.alias}{" "}
              <MovementBadge rank={climber.rank} previousRank={climber.previousRank} />
            </p>
          )}
          {mostPoints && (
            <p class="callout" data-testid="callout-most-points">
              <span class="callout-title">{t.mostPoints}</span> <span aria-hidden="true">{mostPoints.icon}</span> {mostPoints.alias}{" "}
              <span class="gained">+{mostPoints.gained}</span>
            </p>
          )}
        </div>
      )}
    </>
  );
}

const rowElements = (list: HTMLOListElement | null) => (list?.querySelectorAll<HTMLLIElement>(":scope > li") ?? []) as Iterable<HTMLLIElement>;

/** A number counting from `from` up to `to` over the row slide. */
function CountUp({ from, to }: { from: number; to: number }) {
  const [value, setValue] = useState(from);
  useEffect(() => {
    let frame = 0;
    let start: number | undefined;
    const step = (now: number) => {
      start ??= now;
      const progress = Math.min((now - start) / MOVE_MS, 1);
      setValue(Math.round(from + (to - from) * progress));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [from, to]);
  return <>{value}</>;
}
