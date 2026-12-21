import { useState } from "preact/hooks";
import { api, saveToken } from "../../api.ts";

/** Asks for a Quiz's Host password and stores the Host token it gets back. */
export function HostLogin({ quizId, onLogin }: { quizId: string; onLogin: (token: string) => void }) {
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
      <h2>Host password</h2>
      <label>
        Password
        <input type="password" value={password} onInput={(e) => setPassword(e.currentTarget.value)} required />
      </label>
      <button type="submit">Open</button>
      {error && <p role="alert" class="error">{error}</p>}
    </form>
  );
}
