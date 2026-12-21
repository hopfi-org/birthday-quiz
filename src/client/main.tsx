import { render } from "preact";
import "./styles.css";
import { HostEditor } from "./views/HostEditor.tsx";
import { PlayerView } from "./views/PlayerView.tsx";
import { PresenterScreen } from "./views/PresenterScreen.tsx";

function App() {
  if (location.pathname === "/host" || location.pathname.startsWith("/host/")) return <HostEditor />;
  switch (location.pathname) {
    case "/present":
      return <PresenterScreen />;
    case "/play":
      return <PlayerView />;
    default:
      return (
        <main>
          <h1>Birthday Quiz</h1>
          <nav>
            <a href="/host">Host editor</a> · <a href="/present">Presenter Screen</a> · <a href="/play">Player View</a>
          </nav>
        </main>
      );
  }
}

render(<App />, document.getElementById("app")!);
