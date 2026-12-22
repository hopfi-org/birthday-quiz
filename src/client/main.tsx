import { render } from "preact";
import "./styles/index.css";
import { LanguageProvider, useT } from "./i18n.tsx";
import { HostEditor } from "./views/HostEditor.tsx";
import { PlayerView } from "./views/PlayerView.tsx";
import { PresenterScreen } from "./views/PresenterScreen.tsx";

const isView = (name: string) => location.pathname === `/${name}` || location.pathname.startsWith(`/${name}/`);

function Home() {
  const t = useT();
  return (
    <main>
      <h1>{t.appTitle}</h1>
      <nav>
        <a href="/host">{t.hostEditor}</a> · <a href="/present">{t.presenterScreen}</a> · <a href="/play">{t.playerView}</a>
      </nav>
    </main>
  );
}

// The stylesheet picks the theme and the view's own styles from <html>: the Host editor is light, the Player View and
// the Presenter Screen (beamer) are dark.
const view = (["host", "present", "play"] as const).find(isView) ?? "home";
document.documentElement.dataset.view = view;
document.documentElement.dataset.theme = view === "present" || view === "play" ? "dark" : "light";

// Each view sets the Language it speaks: the browser's until it knows its Quiz or Game.
function App() {
  if (isView("host")) return <HostEditor />;
  if (isView("present")) return <PresenterScreen />;
  if (isView("play")) return <PlayerView />;
  return (
    <LanguageProvider>
      <Home />
    </LanguageProvider>
  );
}

render(<App />, document.getElementById("app")!);
