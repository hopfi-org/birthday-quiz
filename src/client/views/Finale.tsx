import { useRef } from "preact/hooks";
import type { GameData, PictureData, PlayState, Podium as PodiumData } from "../api.ts";
import { useT } from "../i18n.tsx";
import { arrangeCollage } from "../photo-book.ts";
import { Leaderboard } from "./Leaderboard.tsx";

/** The Podium's steps from left to right: 2nd, 1st (centre, highest), 3rd. */
const STEP_ORDER = [2, 1, 3];
/** From this many rows on, everyone else is listed in two columns, so the list still fits below the Podium. */
const TWO_COLUMNS_FROM = 6;

/**
 * The final screen of a finished Game: the Podium, revealed by the Host one place at a time, over a collage of the
 * Quiz's Pictures, and below it the next Players as Leaderboard rows (the top 10 of the rest, like any Leaderboard).
 */
export function Finale({ game, play }: { game: GameData; play: PlayState }) {
  const podium = play.podium ?? { places: [], revealed: 0 };
  const onPodium = new Set(podium.places.flatMap((p) => p.players.map((r) => r.alias)));
  const rest = (play.leaderboard ?? []).filter((r) => !onPodium.has(r.alias));
  return (
    <>
      <Collage pictures={play.collage ?? []} />
      <main class="presenter finale">
        <h1>{game.title}</h1>
        {podium.places.length > 0 && <Podium podium={podium} />}
        {rest.length > 0 && (
          <div class={rest.length >= TWO_COLUMNS_FROM ? "finale-rest two-columns" : "finale-rest"}>
            <Leaderboard rows={rest} withCallouts={false} />
          </div>
        )}
      </main>
    </>
  );
}

function Podium({ podium }: { podium: PodiumData }) {
  const t = useT();
  // A place rises into view only when this screen saw it revealed: never after a reload.
  const revealedOnMount = useRef(podium.revealed);
  return (
    <section class="podium" aria-label={t.podium}>
      {STEP_ORDER.map((place) => {
        const order = podium.places.findIndex((p) => p.place === place);
        const players = order < 0 ? [] : podium.places[order].players;
        const revealed = order >= 0 && order < podium.revealed;
        // An empty place (a tie took it) looks covered like the others until a better place is revealed: showing it
        // bare earlier would give the tie away.
        const bare = order < 0 && podium.places.slice(0, podium.revealed).some((p) => p.place < place);
        const caption = place === 1 && revealed ? (players.length > 1 ? t.coWinners : t.winner) : t.placeName(place);
        return (
          <div key={place} class={`podium-step place-${place}`} data-testid={`podium-place-${place}`} data-revealed={String(revealed)} data-empty={String(bare)}>
            {revealed ? (
              <div class={order >= revealedOnMount.current ? "podium-players rise" : "podium-players"}>
                <p class="podium-caption">{caption}</p>
                <ul>
                  {players.map((r) => (
                    <li key={r.alias}>
                      <span class="podium-icon" aria-hidden="true">{r.icon}</span>
                      <span class="podium-alias">
                        {r.alias}
                        {r.isTeam && <span class="team">{t.team}</span>}
                      </span>
                      <span class="score">{r.score}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              !bare && (
                <p class="podium-hidden" aria-label={t.placeName(place)}>
                  ?
                </p>
              )
            )}
            <div class="podium-block" aria-hidden="true">
              {place}
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** The Pictures strewn behind the Podium like prints on a table (photo-book.ts), dimmed so the Podium stands out. */
function Collage({ pictures }: { pictures: PictureData[] }) {
  if (pictures.length === 0) return null;
  const { prints, border } = arrangeCollage(pictures);
  return (
    <div class="collage" aria-hidden="true">
      {pictures.map((p, i) => (
        <img
          key={p.url}
          class="print"
          src={p.url}
          alt=""
          style={{
            left: `${prints[i].left}%`,
            top: `${prints[i].top}%`,
            width: `${prints[i].width}%`,
            height: `${prints[i].height}%`,
            transform: `rotate(${prints[i].rotate}deg)`,
            borderWidth: `${border}cqw`,
          }}
        />
      ))}
    </div>
  );
}
