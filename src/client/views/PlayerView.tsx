import { useEffect, useState } from "preact/hooks";
import { api, ApiError, forgetPlayerToken, getPlayerToken, savePlayerToken, type GameData, type PlayerData } from "../api.ts";
import { useLobby } from "../useLobby.ts";
import { Countdown } from "./Countdown.tsx";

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
  if (player) return <Playing game={game} initial={player} token={getPlayerToken(gameId)!} />;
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

/** The joined Player's screen: follows the Game's phases and re-reads its own answer and result on every change. */
function Playing({ game, initial, token }: { game: GameData; initial: PlayerData; token: string }) {
  const lobby = useLobby(game.id);
  const [player, setPlayer] = useState(initial);
  const [error, setError] = useState("");
  const play = lobby?.play;
  const key = play ? `${play.phase}:${play.position}` : "";
  useEffect(() => {
    if (key) api.me(game.id, token).then(setPlayer, () => {});
  }, [game.id, token, key]);

  if (!play || play.phase === "lobby") return <Welcome game={game} player={player} />;
  const q = play.question;
  if (play.phase === "finished" || (play.phase === "leaderboard" && !q))
    return (
      <main class="welcome">
        <h1>Game over</h1>
        <p>Your Score: <strong data-testid="my-score">{player.score}</strong></p>
        {player.result && (
          <p>{play.phase === "finished" && player.result.rank === 1 && player.score > 0 ? "You won! 🏆" : `You finished at rank ${player.result.rank}`}</p>
        )}
      </main>
    );
  if (!q) return <Welcome game={game} player={player} />;
  const mine = player.answer?.choiceIndex;

  if (play.phase === "revealed" || play.phase === "leaderboard") {
    const result = player.result;
    return (
      <main class="welcome">
        <h1 data-testid="result">{result?.correct ? "Correct!" : mine === undefined ? "Too late" : "Wrong"}</h1>
        <p>
          <strong data-testid="points">+{result?.points ?? 0}</strong> points · Score {player.score}
        </p>
        <p>
          Rank <strong data-testid="rank">{result?.rank ?? "–"}</strong>
        </p>
        <p class="hint">Correct answer: {q.options[q.correctIndex!]}</p>
      </main>
    );
  }

  return (
    <main>
      <p class="hint">
        {play.adHoc ? `Ad Hoc ${play.adHoc.slot} of ${play.adHoc.total}: listen to the Host` : `Question ${play.position} of ${play.questionCount}`}
      </p>
      <h1>{play.adHoc ? `True/False ${play.adHoc.slot}` : q.text}</h1>
      {play.phase === "question" && mine === undefined && <Countdown play={play} />}
      <div class="answer-buttons">
        {q.options.map((option, i) => (
          <button
            key={i}
            type="button"
            class={mine === i ? "chosen" : ""}
            disabled={mine !== undefined || play.phase !== "question"}
            onClick={async () => {
              // The first tap is final: lock the buttons right away, the server keeps only the first answer.
              setPlayer({ ...player, answer: { choiceIndex: i } });
              try {
                await api.answer(game.id, token, i);
              } catch (err) {
                setError((err as Error).message);
                api.me(game.id, token).then(setPlayer, () => {});
              }
            }}
          >
            {option}
          </button>
        ))}
      </div>
      {mine !== undefined && <p data-testid="locked">Answer locked in. Waiting for the others…</p>}
      {mine === undefined && play.phase === "closed" && <p>Answers are closed.</p>}
      {error && <p role="alert" class="error">{error}</p>}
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
