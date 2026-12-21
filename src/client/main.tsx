import { render } from "preact";
import "./styles.css";
import { HostEditor } from "./views/HostEditor.tsx";
import { PlayerView } from "./views/PlayerView.tsx";
import { PresenterScreen } from "./views/PresenterScreen.tsx";

const isView = (name: string) => location.pathname === `/${name}` || location.pathname.startsWith(`/${name}/`);

function App() {
  if (isView("host")) return <HostEditor />;
  if (isView("present")) return <PresenterScreen />;
  if (isView("play")) return <PlayerView />;
  return (
    <main>
      <h1>Birthday Quiz</h1>
      <nav>
        <a href="/host">Host editor</a> · <a href="/present">Presenter Screen</a> · <a href="/play">Player View</a>
      </nav>
    </main>
  );
}

render(<App />, document.getElementById("app")!);
