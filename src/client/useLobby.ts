import { useEffect, useState } from "preact/hooks";
import type { LobbyData } from "./api.ts";

/** Subscribes to a Game over SSE and returns the latest state pushed by the server: lobby plus current Question. */
export function useLobby(gameId: string): LobbyData | null {
  const [lobby, setLobby] = useState<LobbyData | null>(null);
  useEffect(() => {
    const source = new EventSource(`/api/games/${gameId}/stream`);
    source.addEventListener("lobby", (e) => setLobby(JSON.parse((e as MessageEvent).data)));
    return () => source.close();
  }, [gameId]);
  return lobby;
}
