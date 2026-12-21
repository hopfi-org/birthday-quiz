import { useEffect, useState } from "preact/hooks";
import { api, ApiError, forgetToken, getToken, type GameData } from "../api.ts";
import { useLobby } from "../useLobby.ts";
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
  return <Lobby game={game} />;
}

function Lobby({ game }: { game: GameData }) {
  const lobby = useLobby(game.id);
  const players = lobby?.players ?? [];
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
