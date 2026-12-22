# SQLite is the single source of truth for Quiz and Game state, including images

A Game must survive a crash of the app or the Presenter Screen mid-party. Every answer, Score and the Game's current position (Question and phase) is written to a SQLite database before it is acknowledged or shown, and the Presenter Screen and Player Views are stateless views of that data. Quiz images are stored in the same database as BLOBs (resized on upload), so one file holds everything and is trivial to back up or move.

## Considered Options

- **In-memory game state with periodic snapshots**: rejected, because a crash would lose the last answers and the position at the party.
- **Images in a Docker volume or on disk per Quiz**: rejected, because volumes are fixed at container start and cannot be created per Quiz at runtime. It also splits the data across two places that must be backed up together.
- **A client-server database such as Postgres**: rejected as too heavy for one household, and it is not needed because there is a single writer.

## Consequences

- There is a single writer, so the app runs as one instance and does not scale out.
- Database size grows with images, so uploads must be resized and capped.
- What happened in a Game is stored; what can be computed from it is derived, not stored. For example, the Leaderboard's previous ranking (behind Movement) is computed from the saved answers: each Score minus the points of the last Question. The one fact that computation needs and nothing else records is which Question was revealed last, so `game_questions.reveal_order` stores the order of reveals (1, 2, …; NULL until revealed). Ad Hoc slots and prepared Questions interleave, and after the last Ad Hoc slot the Game returns to the Quiz by itself, so neither row ids nor the Game's position give that order. Games revealed before the column existed fall back to the current Question. Likewise the Podium itself is derived from the final Scores, but how many of its places the Host has revealed is part of the Game's position and stored (`games.podium_revealed`), so a reload comes back at the same reveal step.
