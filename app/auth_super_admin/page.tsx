"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { TERMINAL_NAMES } from "@/lib/data";
import { saveDemoSuperAdminSession } from "@/lib/super-admin-session";

const terminalOptions = Object.entries(TERMINAL_NAMES).sort((a, b) =>
  a[1].localeCompare(b[1])
);

export default function SuperAdminSignInPage() {
  const router = useRouter();
  const [terminalId, setTerminalId] = useState("BAHIRDAR");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!username.trim() || !password.trim()) {
      setError("Enter a username and password.");
      return;
    }

    saveDemoSuperAdminSession({ username: username.trim(), terminalId });
    router.replace("/super-admin");
  };

  return (
    <main className="auth-screen">
      <section className="auth-message demo-login-card">
        <p className="eyebrow dark">Terminal oversight · Demo</p>
        <h1>Super-admin sign in</h1>
        <p>
          Choose a terminal to see its admin activity and conversations. This
          demo accepts any non-empty username and password; it does not verify
          credentials or protect terminal data.
        </p>
        <form className="form-fields" onSubmit={submit}>
          <label>
            <span>Terminal</span>
            <select
              value={terminalId}
              onChange={(event) => setTerminalId(event.target.value)}
            >
              {terminalOptions.map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Username</span>
            <input
              autoComplete="username"
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
          <label>
            <span>Password</span>
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {error ? <p role="alert" className="login-error">{error}</p> : null}
          <button className="primary-button" type="submit">Open terminal dashboard</button>
        </form>
      </section>
    </main>
  );
}
