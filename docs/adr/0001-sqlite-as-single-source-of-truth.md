# SQLite is the single source of truth for Quiz and Game state, including images

A Game must survive a crash of the app or the Presenter Screen mid-party. Every answer, Score and the Game's current position (Question and phase) is written to a SQLite database before it is acknowledged or shown, and the Presenter Screen and Player Views are stateless views of that data. Quiz images are stored in the same database as BLOBs (resized on upload), so one file holds everything and is trivial to back up or move.

## Considered Options

- **In-memory game state with periodic snapshots**: rejected, because a crash would lose the last answers and the position at the party.
- **Images in a Docker volume or on disk per Quiz**: rejected, because volumes are fixed at container start and cannot be created per Quiz at runtime. It also splits the data across two places that must be backed up together.
- **A client-server database such as Postgres**: rejected as too heavy for one household, and it is not needed because there is a single writer.

## Consequences

- There is a single writer, so the app runs as one instance and does not scale out.
- Database size grows with images, so uploads must be resized and capped.
