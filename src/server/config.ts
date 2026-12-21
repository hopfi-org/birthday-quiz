const DEFAULT_MINUTES = 120;

/** Idle timeout of Host tokens in ms, from HOST_TOKEN_TIMEOUT_MINUTES (a positive whole number; default 120). */
export function hostTokenTimeoutMs(raw: string | undefined): number {
  if (raw === undefined || raw === "") return DEFAULT_MINUTES * 60_000;
  if (!/^[1-9]\d*$/.test(raw)) {
    throw new Error(`HOST_TOKEN_TIMEOUT_MINUTES must be a positive whole number of minutes, got "${raw}"`);
  }
  return Number(raw) * 60_000;
}
