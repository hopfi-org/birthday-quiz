import { useEffect, useState } from "preact/hooks";
import { api, ApiError, forgetPlayerToken, getPlayerToken, savePlayerToken, type GameData, type PlayerData } from "../api.ts";
import { LanguageProvider, messagesFor, useT } from "../i18n.tsx";
import { useLobby } from "../useLobby.ts";
import { Countdown } from "./Countdown.tsx";
import { MovementBadge } from "./MovementBadge.tsx";
import { OptionBadge } from "./OptionBadge.tsx";

export function PlayerView() {
  const gameId = location.pathname.split("/")[2];
  if (!gameId)
    return (
      <LanguageProvider>
        <NoGame />
      </LanguageProvider>
    );
  return <Game gameId={gameId} />;
}

/** `/play` without a Game id: the Game code is typed here. No Game is known yet, so the browser's language applies. */
function NoGame() {
  const t = useT();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main>
      <h1>{t.playerView}</h1>
      <p>{t.scanQr}</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const { gameId } = await api.gameByCode(code);
            location.assign(`/play/${gameId}`);
          } catch (err) {
            setError((err as Error).message);
            setBusy(false);
          }
        }}
      >
        <label>
          {t.gameCodeLabel}
          <input
            class="code-input"
            inputMode="numeric"
            autocomplete="off"
            maxLength={6}
            value={code}
            onInput={(e) => {
              setCode(e.currentTarget.value.replace(/\D/g, ""));
              setError("");
            }}
          />
        </label>
        <button type="submit" disabled={busy || code.length !== 6}>
          {t.gameCodeSubmit}
        </button>
        {error && <p role="alert" class="error">{error}</p>}
      </form>
    </main>
  );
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

  // The Game's Language decides, whatever the phone's browser language is.
  const t = messagesFor(game?.language);
  let content;
  if (error) content = <main><p role="alert" class="error">{error}</p></main>;
  else if (!ready || !game) content = <main><p>{t.loading}</p></main>;
  else if (player) content = <Playing game={game} initial={player} token={getPlayerToken(gameId)!} />;
  else if (game.status === "finished")
    content = (
      <main>
        <h1>{game.title}</h1>
        <p>{t.gameAlreadyOver}</p>
      </main>
    );
  else
    content = (
      <JoinForm
        game={game}
        onJoined={(token, joined) => {
          savePlayerToken(gameId, token);
          setPlayer(joined);
        }}
      />
    );
  return <LanguageProvider language={game?.language}>{content}</LanguageProvider>;
}

function JoinForm({ game, onJoined }: { game: GameData; onJoined: (token: string, player: PlayerData) => void }) {
  const t = useT();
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
        <p>{t.randomNameInfo}</p>
        <label class="check">
          <input type="checkbox" checked={isTeam} onChange={(e) => setIsTeam(e.currentTarget.checked)} />
          {t.teamCheckbox}
        </label>
        <button type="submit" disabled={busy}>
          {t.joinGame}
        </button>
        {error && <p role="alert" class="error">{error}</p>}
      </form>
    </main>
  );
}

/** The joined Player's screen: follows the Game's phases and re-reads its own answer and result on every change. */
function Playing({ game, initial, token }: { game: GameData; initial: PlayerData; token: string }) {
  const t = useT();
  const lobby = useLobby(game.id);
  const [player, setPlayer] = useState(initial);
  const [error, setError] = useState("");
  const play = lobby?.play;
  const key = play ? `${play.phase}:${play.position}` : "";
  useEffect(() => {
    if (key) api.me(game.id, token).then(setPlayer, () => {});
  }, [game.id, token, key]);

  return (
    <>
      <PlayerHeader player={player} />
      {screen()}
    </>
  );

  /** The screen for the Game's current phase, below the header. */
  function screen() {
    if (!play || play.phase === "lobby") return <Welcome game={game} player={player} />;
    const q = play.question;
    if (play.phase === "finished" || (play.phase === "leaderboard" && !q))
      return (
        <main class="welcome">
          <h1>{t.gameOver}</h1>
          <p>{t.yourScore} <strong data-testid="my-score">{player.score}</strong></p>
          {player.result && (
            <p>{play.phase === "finished" && player.result.rank === 1 && player.score > 0 ? t.youWon : t.finishedAtRank(player.result.rank)}</p>
          )}
        </main>
      );
    if (!q) return <Welcome game={game} player={player} />;
    const mine = player.answer?.choiceIndex;

    if (play.phase === "revealed" || play.phase === "leaderboard") {
      const result = player.result;
      return (
        <main class="welcome">
          <h1 data-testid="result">{result?.correct ? t.correct : mine === undefined ? t.tooLate : t.wrong}</h1>
          <p class="result-line">
            {/* "+850 points · ▲2 → Rank 3"; no Movement after the first Question. */}
            <strong data-testid="points">+{result?.points ?? 0}</strong> {t.pointsWord} ·{" "}
            {result && result.previousRank !== null && (
              <>
                <MovementBadge rank={result.rank} previousRank={result.previousRank} testId="movement" /> →{" "}
              </>
            )}
            {t.rank} <strong data-testid="rank">{result?.rank ?? "–"}</strong>
          </p>
          {result && (
            <p class="hint correct-answer">
              <OptionBadge index={result.correctIndex} /> {t.correctAnswerIs(result.correctOption)}
            </p>
          )}
        </main>
      );
    }

    return (
      <main>
        <p class="hint">
          {play.adHoc ? t.adHocListen(play.adHoc.slot, play.adHoc.total) : t.questionOf(play.position, play.questionCount)}
        </p>
        <h1>{play.adHoc ? t.adHocTitle(play.adHoc.slot) : q.text}</h1>
        {play.phase === "question" && mine === undefined && <Countdown play={play} />}
        <div class="answer-buttons">
          {q.options.map((option, i) => (
            <button
              key={i}
              type="button"
              class={mine === i ? "chosen" : ""}
              aria-pressed={mine === i}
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
              <OptionBadge index={i} />
              <span class="option-text">{option}</span>
              {mine === i && (
                <span class="chosen-mark" aria-hidden="true">
                  ✓ {t.yourAnswer}
                </span>
              )}
            </button>
          ))}
        </div>
        {mine !== undefined && <p data-testid="locked">{t.answerLocked}</p>}
        {mine === undefined && play.phase === "closed" && <p>{t.answersClosed}</p>}
        {error && <p role="alert" class="error">{error}</p>}
      </main>
    );
  }
}

/** Shown above every screen once a Player has joined: who they are and how they are doing. */
function PlayerHeader({ player }: { player: PlayerData }) {
  const t = useT();
  return (
    <header class="player-header">
      <span class="player-header-alias" data-testid="header-alias">
        <AliasLabel player={player} />
      </span>
      <span class="player-header-score">
        {t.scoreWord} <strong data-testid="header-score">{player.score}</strong>
      </span>
    </header>
  );
}

/** A Player's Alias with its icon; the icon is only decoration for screen readers. */
function AliasLabel({ player }: { player: PlayerData }) {
  return (
    <>
      <span aria-hidden="true">{player.icon}</span> {player.alias}
    </>
  );
}

function Welcome({ game, player }: { game: GameData; player: PlayerData }) {
  const t = useT();
  return (
    <main class="welcome">
      <h1>{game.title}</h1>
      <p>{t.youAre}</p>
      <p class="alias" data-testid="my-alias">
        <AliasLabel player={player} />
      </p>
      {player.isTeam && <p>{t.playingAsTeam}</p>}
      <p>{t.waitingForHost}</p>
    </main>
  );
}
