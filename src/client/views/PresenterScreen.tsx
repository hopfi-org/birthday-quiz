import { useEffect, useState } from "preact/hooks";
import { api, ApiError, forgetToken, getToken, type GameData, type PlayState } from "../api.ts";
import { useLobby } from "../useLobby.ts";
import { Countdown } from "./Countdown.tsx";
import { HostLogin } from "./host/HostLogin.tsx";

export function PresenterScreen() {
  const gameId = location.pathname.split("/")[2];
  if (!gameId)
    return (
      <main>
        <h1>Presenter Screen</h1>
        <p>
          Start a Game from the <a href="/host">Host editor</a> to show it here.
        </p>
      </main>
    );
  return <Game gameId={gameId} />;
}

function Game({ gameId }: { gameId: string }) {
  const [game, setGame] = useState<GameData | null>(null);
  const [error, setError] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const g = await api.getGame(gameId);
        setGame(g);
        // A stored token may be stale (expired, or from a replaced database): ask the server before trusting it.
        const stored = getToken(g.quizId);
        if (stored) {
          try {
            await api.presenterGame(gameId, stored);
            setToken(stored);
          } catch (err) {
            if (!(err instanceof ApiError && err.status === 401)) throw err;
            forgetToken(g.quizId);
          }
        }
      } catch (err) {
        setError((err as Error).message);
      }
      setChecked(true);
    })();
  }, [gameId]);

  if (error) return <main><p role="alert" class="error">{error}</p></main>;
  if (!game || !checked) return <main><p>Loading…</p></main>;
  // The Presenter Screen is opened with the Quiz's Host password.
  if (!token)
    return (
      <main>
        <h1>Presenter Screen</h1>
        <HostLogin quizId={game.quizId} onLogin={setToken} />
      </main>
    );
  return <Live game={game} token={token} />;
}

const NEXT_LABEL: Record<PlayState["phase"], string> = {
  lobby: "Show first Question",
  question: "Close answers",
  closed: "Reveal answer",
  revealed: "Show Leaderboard",
  leaderboard: "Next Question",
  finished: "",
};

function Live({ game, token }: { game: GameData; token: string }) {
  const lobby = useLobby(game.id);
  const [error, setError] = useState("");
  if (!lobby) return <main><p>Loading…</p></main>;
  const { play } = lobby;
  const lastQuestion = play.position >= play.questionCount;
  const label = play.phase === "leaderboard" && lastQuestion ? "Finish Game" : NEXT_LABEL[play.phase];
  return (
    <>
      {play.phase === "lobby" ? <Lobby game={game} players={lobby.players} /> : <Stage game={game} play={play} />}
      <footer class="host-controls">
        {label && (
          <button
            type="button"
            onClick={() =>
              api.advance(game.id, token, { phase: play.phase, position: play.position }).then(
                () => setError(""),
                (err) => setError((err as Error).message),
              )
            }
          >
            {label}
          </button>
        )}
        {error && <p role="alert" class="error">{error}</p>}
      </footer>
    </>
  );
}

function Stage({ game, play }: { game: GameData; play: PlayState }) {
  const q = play.question;
  if (play.phase === "finished" || (play.phase === "leaderboard" && !q))
    return (
      <main class="presenter">
        <h1>{game.title}</h1>
        <h2>Final Leaderboard</h2>
        <Leaderboard rows={play.leaderboard ?? []} />
      </main>
    );
  return (
    <main class="presenter">
      <p class="hint">
        Question {play.position} of {play.questionCount}
      </p>
      {play.phase === "leaderboard" ? (
        <>
          <h2>Leaderboard</h2>
          <Leaderboard rows={play.leaderboard ?? []} />
        </>
      ) : (
        q && (
          <>
            <h1 data-testid="question-text">{q.text}</h1>
            {q.imageUrl && <img class="question-image" src={q.imageUrl} alt="" />}
            {play.phase === "question" && <Countdown play={play} />}
            <ol class="choices" aria-label="Answer options">
              {q.options.map((option, i) => (
                <li key={i} class={q.correctIndex === i ? "correct" : q.correctIndex !== undefined ? "wrong" : ""}>
                  {option}
                  {q.correctIndex === i && <strong> ✓ Correct</strong>}
                </li>
              ))}
            </ol>
            <p data-testid="answered-count">
              {play.answeredCount} answered{play.phase === "closed" ? " · answers closed" : ""}
            </p>
          </>
        )
      )}
    </main>
  );
}

function Leaderboard({ rows }: { rows: NonNullable<PlayState["leaderboard"]> }) {
  return (
    <ol class="leaderboard" aria-label="Leaderboard">
      {rows.map((r) => (
        <li key={r.alias} data-rank={r.rank}>
          <span class="rank">{r.rank}</span> <span aria-hidden="true">{r.icon}</span> {r.alias}
          {r.isTeam && <span class="team"> · Team</span>}
          <span class="score">{r.score}</span>
        </li>
      ))}
    </ol>
  );
}

function Lobby({ game, players }: { game: GameData; players: { alias: string; icon: string; isTeam: boolean }[] }) {
  return (
    <main class="presenter">
      <h1>{game.title}</h1>
      <section class="join">
        <img src={`/api/games/${game.id}/qr.svg`} alt="QR code to join the Game" width={280} height={280} />
        <p>Scan to join, or open</p>
        <p class="join-url">{game.joinUrl}</p>
      </section>
      <section>
        <h2>
          Players (<span data-testid="player-count">{players.length}</span>)
        </h2>
        {players.length === 0 ? (
          <p>Waiting for the first Player…</p>
        ) : (
          <ul class="players" aria-label="Players">
            {players.map((p) => (
              <li key={p.alias}>
                <span class="icon" aria-hidden="true">{p.icon}</span> {p.alias}
                {p.isTeam && <span class="team"> · Team</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
