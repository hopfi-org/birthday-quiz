import { useEffect, useState } from "preact/hooks";
import { api, ApiError, forgetPlayerToken, getPlayerToken, savePlayerToken, type GameData, type PlayerData } from "../api.ts";

export function PlayerView() {
  const gameId = location.pathname.split("/")[2];
  if (!gameId)
    return (
      <main>
        <h1>Player View</h1>
        <p>Scan the QR code on the screen to join the Game.</p>
      </main>
    );
  return <Game gameId={gameId} />;
}

function Game({ gameId }: { gameId: string }) {
  const [game, setGame] = useState<GameData | null>(null);
  const [player, setPlayer] = useState<PlayerData | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  // A reload or reconnect keeps the Alias: the browser token identifies the Player.
  useEffect(() => {
    (async () => {
      try {
        setGame(await api.getGame(gameId));
        const token = getPlayerToken(gameId);
        if (token) {
          try {
            setPlayer(await api.me(gameId, token));
          } catch (err) {
            if (err instanceof ApiError && err.status === 401) forgetPlayerToken(gameId);
            else throw err;
          }
        }
      } catch (err) {
        setError((err as Error).message);
      }
      setReady(true);
    })();
  }, [gameId]);

  if (error) return <main><p role="alert" class="error">{error}</p></main>;
  if (!ready || !game) return <main><p>Loading…</p></main>;
  if (player) return <Welcome game={game} player={player} />;
  if (game.status === "finished")
    return (
      <main>
        <h1>{game.title}</h1>
        <p>This Game is already over.</p>
      </main>
    );
  return (
    <JoinForm
      game={game}
      onJoined={(token, joined) => {
        savePlayerToken(gameId, token);
        setPlayer(joined);
      }}
    />
  );
}

function JoinForm({ game, onJoined }: { game: GameData; onJoined: (token: string, player: PlayerData) => void }) {
  const [isTeam, setIsTeam] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main>
      <h1>{game.title}</h1>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const { token, player } = await api.joinGame(game.id, isTeam);
            onJoined(token, player);
          } catch (err) {
            setError((err as Error).message);
            setBusy(false);
          }
        }}
      >
        <p>You get a random funny name. No sign-up needed.</p>
        <label class="check">
          <input type="checkbox" checked={isTeam} onChange={(e) => setIsTeam(e.currentTarget.checked)} />
          We're a couple or group on one phone
        </label>
        <button type="submit" disabled={busy}>
          Join the Game
        </button>
        {error && <p role="alert" class="error">{error}</p>}
      </form>
    </main>
  );
}

function Welcome({ game, player }: { game: GameData; player: PlayerData }) {
  return (
    <main class="welcome">
      <h1>{game.title}</h1>
      <p>You are</p>
      <p class="alias" data-testid="my-alias">
        <span aria-hidden="true">{player.icon}</span> {player.alias}
      </p>
      {player.isTeam && <p>Playing as a Team</p>}
      <p>Waiting for the Host to start…</p>
    </main>
  );
}
