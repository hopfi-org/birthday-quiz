import { useState } from "preact/hooks";
import { api, saveToken } from "../../api.ts";
import { useT } from "../../i18n.tsx";

/** Asks for a Quiz's Host password and stores the Host token it gets back. */
export function HostLogin({ quizId, onLogin }: { quizId: string; onLogin: (token: string) => void }) {
  const t = useT();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const { token } = await api.login(quizId, password);
          saveToken(quizId, token);
          onLogin(token);
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <h2>{t.hostPassword}</h2>
      <label>
        {t.password}
        <input type="password" value={password} onInput={(e) => setPassword(e.currentTarget.value)} required />
      </label>
      <button type="submit">{t.open}</button>
      {error && <p role="alert" class="error">{error}</p>}
    </form>
  );
}
