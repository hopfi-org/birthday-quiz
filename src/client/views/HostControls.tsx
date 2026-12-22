import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { AdvanceOptions, PlayState } from "../api.ts";
import { useT, type Messages } from "../i18n.tsx";

/** The bar hides this long after the last mouse movement. */
const HIDE_AFTER_MS = 3000;

/** The keys that take the Game one step on: Space and → on a keyboard, PageDown from a presenter clicker. */
const NEXT_KEYS = [" ", "ArrowRight", "PageDown"];

/** One thing the Host can do now, with the keys (KeyboardEvent.key, letters in lower case) that do it too. */
export interface Control {
  label: string;
  options?: AdvanceOptions;
  keys: string[];
}

/** What the Host can do next. In Ad Hoc mode the Host marks the correct answer instead of just revealing it. */
export function controlsFor(play: PlayState, t: Messages): Control[] {
  const next = (label: string): Control => ({ label, keys: NEXT_KEYS });
  if (play.adHoc) {
    if (play.phase === "question") return [next(t.closeVoting)];
    // Judging the answer is never on the "next" keys: a stray clicker press must not decide it.
    if (play.phase === "closed")
      return [
        { label: t.trueIsCorrect, options: { correctIndex: 0 }, keys: [t.trueKey] },
        { label: t.falseIsCorrect, options: { correctIndex: 1 }, keys: [t.falseKey] },
      ];
    if (play.phase === "revealed") return [next(t.showLeaderboard)];
    if (play.phase === "leaderboard") {
      const back: Control = { label: t.backToQuiz, options: { to: "quiz" }, keys: [t.quizKey] };
      // Without a slot left, going back to the Quiz is the only step on.
      return play.adHocLeft > 0 ? [next(t.nextAdHoc), back] : [{ ...back, keys: [...NEXT_KEYS, t.quizKey] }];
    }
    return [];
  }
  // The final screen: one step per Podium place, third place first.
  if (play.phase === "finished") {
    const place = play.podium?.places[play.podium.revealed];
    return place ? [next(t.revealPlace(place.place))] : [];
  }
  const lastQuestion = play.position >= play.questionCount;
  const label = play.phase === "leaderboard" && lastQuestion ? t.finishGame : t.nextLabel[play.phase];
  const controls = label ? [next(label)] : [];
  if (play.phase === "leaderboard" && play.adHocLeft > 0) controls.push({ label: t.adHocMode, options: { to: "adhoc" }, keys: [t.adHocKey] });
  return controls;
}

/**
 * The Host's control bar at the bottom of the Presenter Screen. Out of the audience's sight until the mouse moves
 * (and while it holds keyboard focus or shows an error); every action also has a keyboard shortcut, so a presenter
 * clicker or a keyboard drives the Game without it.
 */
export function HostControls({ controls, send, error }: { controls: Control[]; send: (options?: AdvanceOptions) => void; error: string }) {
  const t = useT();
  const [mouseMoved, setMouseMoved] = useState(false);
  // The key handler is registered once and reads the controls of the moment.
  const latest = useRef({ controls, send });
  latest.current = { controls, send };

  // Registered right after the first render, not after the paint: a clicker pressed as the screen appears still works.
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onMouseMove = () => {
      setMouseMoved(true);
      clearTimeout(timer);
      timer = setTimeout(() => setMouseMoved(false), HIDE_AFTER_MS);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const control = latest.current.controls.find((c) => c.keys.includes(key));
      if (!control) return;
      // Also keeps Space from pressing a focused button a second time, and from scrolling.
      e.preventDefault();
      latest.current.send(control.options);
    };
    addEventListener("mousemove", onMouseMove);
    addEventListener("keydown", onKeyDown);
    return () => {
      clearTimeout(timer);
      removeEventListener("mousemove", onMouseMove);
      removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <footer class="host-controls" data-visible={String(mouseMoved || !!error)}>
      {controls.map((c) => (
        <button key={c.label} type="button" onClick={() => send(c.options)} aria-keyshortcuts={c.keys.map((k) => keyName(k, t).aria).join(" ")}>
          {c.label}
          {/* Seen, not read out: aria-keyshortcuts tells screen readers, and the button keeps its plain name. */}
          {c.keys.flatMap((k) => keyName(k, t).shown ?? []).map((k) => (
            <kbd key={k} aria-hidden="true">
              {k}
            </kbd>
          ))}
        </button>
      ))}
      {error && <p role="alert" class="error">{error}</p>}
    </footer>
  );
}

/**
 * How a key is named: `shown` in the bar (none for PageDown, the clicker's: the bar stays short), `aria` in
 * aria-keyshortcuts syntax. Letters in capitals.
 */
function keyName(key: string, t: Messages): { shown?: string; aria: string } {
  if (key === " ") return { shown: t.spaceKey, aria: "Space" };
  if (key === "ArrowRight") return { shown: "→", aria: key };
  if (key === "PageDown") return { aria: key };
  return { shown: key.toUpperCase(), aria: key.toUpperCase() };
}

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
