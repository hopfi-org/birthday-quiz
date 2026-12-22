import { useRef, useState } from "preact/hooks";
import { useT } from "../../i18n.tsx";

export type SaveState = { status: "idle" | "saving" | "saved" } | { status: "error"; error: string };

/**
 * Autosave of one settings field (title, Language, Ad Hoc count, expected Players): `commit` runs a save and tracks
 * its outcome for SaveStatus. A failed save keeps what the Host typed; the field shows why. Saves run one after
 * another, so quick changes (two taps on +) reach the server in order and the last one wins.
 */
export function useAutosave(): [SaveState, (save: () => Promise<unknown>) => Promise<boolean>] {
  const [state, setState] = useState<SaveState>({ status: "idle" });
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);
  const commit = (save: () => Promise<unknown>) => {
    setState({ status: "saving" });
    pending.current++;
    const done = queue.current.then(async () => {
      try {
        await save();
        // "Saved" only once nothing newer is still waiting.
        if (pending.current === 1) setState({ status: "saved" });
        return true;
      } catch (err) {
        setState({ status: "error", error: (err as Error).message });
        return false;
      } finally {
        pending.current--;
      }
    });
    queue.current = done;
    return done;
  };
  return [state, commit];
}

/** The small "Saving… / Saved ✓" note beside a field, or the error when saving failed. */
export function SaveStatus({ state, testId }: { state: SaveState; testId: string }) {
  const t = useT();
  return (
    <>
      <span class="save-status" aria-live="polite" data-testid={testId}>
        {state.status === "saving" ? t.saving : state.status === "saved" ? t.saved : ""}
      </span>
      {state.status === "error" && (
        <p role="alert" class="error">
          {state.error}
        </p>
      )}
    </>
  );
}
