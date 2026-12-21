import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { type Alias, pickAlias } from "./alias-pool.ts";
import { inTransaction } from "./db.ts";
import type { Language } from "./language.ts";

export interface Player {
  alias: string;
  icon: string;
  isTeam: boolean;
  score: number;
}

interface Row {
  alias_name: string;
  alias_icon: string;
  is_team: number;
  score: number;
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const toPlayer = (r: Row): Player => ({ alias: r.alias_name, icon: r.alias_icon, isTeam: r.is_team === 1, score: r.score });

/** The Players of Games. A Player is identified by a browser token, so a reload keeps the Alias. */
export class Players {
  private db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** Adds a Player with a random Alias that no other Player of this Game has, and 0 points. */
  join(gameId: string, isTeam: boolean): { token: string; player: Player } {
    const token = randomBytes(32).toString("hex");
    return inTransaction(this.db, () => {
      const taken = new Set(
        (this.db.prepare("SELECT alias_name FROM players WHERE game_id = ?").all(gameId) as { alias_name: string }[]).map(
          (r) => r.alias_name,
        ),
      );
      const authored = this.db
        .prepare("SELECT name, icon FROM game_aliases WHERE game_id = ? ORDER BY position, id")
        .all(gameId) as unknown as Alias[];
      const language = (this.db.prepare("SELECT language FROM games WHERE id = ?").get(gameId) as { language: Language } | undefined)?.language;
      const alias = pickAlias(authored, taken, language);
      this.db
        .prepare(
          "INSERT INTO players (game_id, token_hash, alias_name, alias_icon, is_team, joined_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(gameId, sha256(token), alias.name, alias.icon, isTeam ? 1 : 0, new Date().toISOString());
      return { token, player: { alias: alias.name, icon: alias.icon, isTeam, score: 0 } };
    });
  }

  byToken(gameId: string, token: string): Player | undefined {
    const row = this.db
      .prepare("SELECT alias_name, alias_icon, is_team, score FROM players WHERE game_id = ? AND token_hash = ?")
      .get(gameId, sha256(token)) as Row | undefined;
    return row && toPlayer(row);
  }

  /** The Player's id for a browser token; internal, never sent to clients. */
  idByToken(gameId: string, token: string): number | undefined {
    const row = this.db.prepare("SELECT id FROM players WHERE game_id = ? AND token_hash = ?").get(gameId, sha256(token)) as
      | { id: number }
      | undefined;
    return row?.id;
  }

  count(gameId: string): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM players WHERE game_id = ?").get(gameId) as { n: number }).n;
  }

  /** Everyone in the Game in the order they joined. Never includes tokens. */
  list(gameId: string): Player[] {
    const rows = this.db
      .prepare("SELECT alias_name, alias_icon, is_team, score FROM players WHERE game_id = ? ORDER BY id")
      .all(gameId) as unknown as Row[];
    return rows.map(toPlayer);
  }
}
