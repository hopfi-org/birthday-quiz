import { useTick } from "../useTick.ts";

export function LiveValue() {
  const tick = useTick();
  return (
    <p>
      Live value: <strong data-testid="live-value">{tick ?? "connecting…"}</strong>
    </p>
  );
}
