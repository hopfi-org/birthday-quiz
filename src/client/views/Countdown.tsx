import { useEffect, useState } from "preact/hooks";
import type { PlayState } from "../api.ts";

/** Seconds left on the open Question, on the server's clock (so a wrong phone clock does not matter). */
export function Countdown({ play }: { play: PlayState }) {
  const question = play.question!;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  // serverNow was sampled when this state was sent; offset the local clock so both agree.
  const [offset] = useState(() => play.serverNow - Date.now());
  const left = Math.max(0, Math.ceil((question.openedAt + question.timeLimitSeconds * 1000 - (now + offset)) / 1000));
  return <p class="countdown" data-testid="countdown">{play.phase === "question" ? left : 0}s</p>;
}
