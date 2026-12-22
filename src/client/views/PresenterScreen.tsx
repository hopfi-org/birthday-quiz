import { useEffect, useRef, useState } from "preact/hooks";
import { api, ApiError, forgetToken, getToken, type AdvanceOptions, type GameData, type Phase, type PlayState } from "../api.ts";
import { LanguageProvider, messagesFor, useT } from "../i18n.tsx";
import { useLobby } from "../useLobby.ts";
import { Countdown } from "./Countdown.tsx";
import { HostLogin } from "./host/HostLogin.tsx";
import { Leaderboard } from "./Leaderboard.tsx";
import { QuestionSlide } from "./QuestionSlide.tsx";

export function PresenterScreen() {
  const gameId = location.pathname.split("/")[2];
  if (!gameId)
    return (
      <LanguageProvider>
        <Start />
      </LanguageProvider>
    );
  return <Game gameId={gameId} />;
}

function Start() {
  const t = useT();
  return (
    <main>
      <h1>{t.presenterScreen}</h1>
      <p>
        {t.startFromHostBefore}
        <a href="/host">{t.hostEditor}</a>
        {t.startFromHostAfter}
      </p>
    </main>
  );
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

  // Everyone looking at the Game sees its Language, not the browser's.
  const t = messagesFor(game?.language);
  let content;
  if (error) content = <main><p role="alert" class="error">{error}</p></main>;
  else if (!game || !checked) content = <main><p>{t.loading}</p></main>;
  // The Presenter Screen is opened with the Quiz's Host password.
  else if (!token)
    content = (
      <main>
        <h1>{t.presenterScreen}</h1>
        <HostLogin quizId={game.quizId} onLogin={setToken} />
      </main>
    );
  else content = <Live game={game} token={token} />;
  return <LanguageProvider language={game?.language}>{content}</LanguageProvider>;
}

function Live({ game, token }: { game: GameData; token: string }) {
  const t = useT();
  const lobby = useLobby(game.id);
  const [error, setError] = useState("");
  // The Leaderboard animates only when this screen saw it follow the reveal: never after a reload or a later step.
  const seen = useRef<{ step: string; phase: Phase } | null>(null);
  const animateBoard = useRef(false);
  if (lobby) {
    const { phase } = lobby.play;
    const step = stepOf(lobby.play);
    if (step !== seen.current?.step) {
      animateBoard.current = seen.current?.phase === "revealed" && phase === "leaderboard";
      seen.current = { step, phase };
    }
  }
  if (!lobby) return <main><p>{t.loading}</p></main>;
  const { play } = lobby;
  const lastQuestion = play.position >= play.questionCount;
  const send = (options: AdvanceOptions = {}) =>
    api.advance(game.id, token, { phase: play.phase, position: play.position }, options).then(
      () => setError(""),
      (err) => setError((err as Error).message),
    );
  // What the Host can do next. In Ad Hoc mode the Host marks the correct answer instead of just revealing it.
  const controls: { label: string; options?: AdvanceOptions }[] = [];
  if (play.adHoc) {
    if (play.phase === "question") controls.push({ label: t.closeVoting });
    else if (play.phase === "closed")
      controls.push({ label: t.trueIsCorrect, options: { correctIndex: 0 } }, { label: t.falseIsCorrect, options: { correctIndex: 1 } });
    else if (play.phase === "revealed") controls.push({ label: t.showLeaderboard });
    else if (play.phase === "leaderboard") {
      if (play.adHocLeft > 0) controls.push({ label: t.nextAdHoc });
      controls.push({ label: t.backToQuiz, options: { to: "quiz" } });
    }
  } else {
    const label = play.phase === "leaderboard" && lastQuestion ? t.finishGame : t.nextLabel[play.phase];
    if (label) controls.push({ label });
    if (play.phase === "leaderboard" && play.adHocLeft > 0) controls.push({ label: t.adHocMode, options: { to: "adhoc" } });
  }
  return (
    <>
      {play.phase === "lobby" ? <Lobby game={game} players={lobby.players} /> : <Stage game={game} play={play} animateBoard={animateBoard.current} />}
      <footer class="host-controls">
        {controls.map((c) => (
          <button key={c.label} type="button" onClick={() => send(c.options)}>
            {c.label}
          </button>
        ))}
        {error && <p role="alert" class="error">{error}</p>}
      </footer>
    </>
  );
}

/** One step of the Game: phase, Question and Ad Hoc slot. Each Leaderboard is its own step. */
const stepOf = (play: PlayState) => `${play.phase}:${play.position}:${play.adHoc?.slot ?? 0}`;

function Stage({ game, play, animateBoard }: { game: GameData; play: PlayState; animateBoard: boolean }) {
  const t = useT();
  const q = play.question;
  if (play.phase === "finished" || (play.phase === "leaderboard" && !q)) {
    const rows = play.leaderboard ?? [];
    // Tied top Scores share rank 1: all of them win.
    // Nobody wins before the Game is over, or without a point.
    const winners = play.phase === "finished" ? rows.filter((r) => r.rank === 1 && r.score > 0) : [];
    return (
      <main class="presenter">
        <h1>{game.title}</h1>
        {winners.length > 0 && (
          <section class="winners" aria-label={winners.length > 1 ? t.coWinners : t.winner}>
            <h2>{winners.length > 1 ? t.coWinners : t.winner}</h2>
            <ul>
              {winners.map((w) => (
                <li key={w.alias} data-testid="winner">
                  <span aria-hidden="true">🏆 {w.icon}</span> {w.alias}
                  {w.isTeam && <span class="team">{t.team}</span>}
                  <span class="score">{w.score}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <h2>{play.phase === "finished" ? t.finalLeaderboard : t.leaderboard}</h2>
        <Leaderboard rows={rows} />
      </main>
    );
  }
  const hint = play.adHoc ? t.adHocOf(play.adHoc.slot, play.adHoc.total) : t.questionOf(play.position, play.questionCount);
  if (play.phase === "leaderboard")
    return (
      <main class="presenter">
        <p class="hint">{hint}</p>
        <h2>{t.leaderboard}</h2>
        <Leaderboard key={stepOf(play)} rows={play.leaderboard ?? []} animate={animateBoard} />
      </main>
    );
  if (!q) return <main class="presenter" />;
  // question, closed and revealed: the same slide, so the Pictures stay where they are between the phases.
  return (
    <main class="presenter presenter-slide">
      <QuestionSlide
        hint={hint}
        text={play.adHoc ? t.adHocTitle(play.adHoc.slot) : q.text}
        options={q.options}
        pictures={q.pictures}
        correctIndex={q.correctIndex}
        timer={play.phase === "question" && <Countdown play={play} />}
        footer={
          <p class="answered" data-testid="answered-count">
            {t.answeredCount(play.answeredCount)}{play.phase === "closed" ? t.answersClosedSuffix : ""}
          </p>
        }
      />
    </main>
  );
}

function Lobby({ game, players }: { game: GameData; players: { alias: string; icon: string; isTeam: boolean }[] }) {
  const t = useT();
  return (
    <main class="presenter">
      <h1>{game.title}</h1>
      <section class="join">
        <div class="join-qr">
          <img src={`/api/games/${game.id}/qr.svg`} alt={t.qrAlt} width={240} height={240} />
          <p>{t.scanToJoin}</p>
        </div>
        <div class="join-or">
          <p>{t.orOpenAddress}</p>
          <p class="join-url">{game.shortUrl}</p>
          {game.joinCode && (
            <>
              <p>{t.orEnterCode}</p>
              <p class="join-code" aria-label={t.joinCodeLabel}>
                {game.joinCode}
              </p>
            </>
          )}
        </div>
      </section>
      <section>
        <h2>
          {t.players} (<span data-testid="player-count">{players.length}</span>)
        </h2>
        {players.length === 0 ? (
          <p>{t.waitingFirstPlayer}</p>
        ) : (
          <ul class="players" aria-label={t.players}>
            {players.map((p) => (
              <li key={p.alias}>
                <span class="icon" aria-hidden="true">{p.icon}</span> {p.alias}
                {p.isTeam && <span class="team">{t.team}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
