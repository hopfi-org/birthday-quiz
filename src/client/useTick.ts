import { useEffect, useState } from "preact/hooks";

/** Subscribes to the server's SSE stream and returns the latest pushed value. */
export function useTick(): number | null {
  const [tick, setTick] = useState<number | null>(null);
  useEffect(() => {
    const source = new EventSource("/api/stream");
    source.addEventListener("tick", (e) => setTick(JSON.parse((e as MessageEvent).data).tick));
    return () => source.close();
  }, []);
  return tick;
}
