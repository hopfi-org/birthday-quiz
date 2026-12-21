type Listener = () => void;

/** Tells everyone watching a Game's lobby that it changed. The state itself lives in SQLite (ADR-0001). */
export class GameHub {
  private listeners = new Map<string, Set<Listener>>();

  subscribe(gameId: string, listener: Listener): () => void {
    const set = this.listeners.get(gameId) ?? new Set();
    this.listeners.set(gameId, set);
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(gameId);
    };
  }

  publish(gameId: string): void {
    for (const listener of this.listeners.get(gameId) ?? []) listener();
  }
}
