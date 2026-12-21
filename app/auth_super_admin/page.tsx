"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { catalogTerminals, useRouteCatalog } from "@/lib/route-catalog";
import { saveDemoSuperAdminSession } from "@/lib/super-admin-session";

export default function SuperAdminSignInPage() {
  useRouteCatalog();
  const router = useRouter();
  const terminalOptions = catalogTerminals();
  const [terminalId, setTerminalId] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const effectiveTerminalId = terminalOptions.some(
    (terminal) => terminal.code === terminalId
  )
    ? terminalId
    : terminalOptions[0]?.code ?? "";

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!username.trim() || !password.trim()) {
      setError("Enter a username and password.");
      return;
    }

    saveDemoSuperAdminSession({
      username: username.trim(),
      terminalId: effectiveTerminalId,
    });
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
              value={effectiveTerminalId}
              onChange={(event) => setTerminalId(event.target.value)}
            >
              {terminalOptions.map((terminal) => (
                <option key={terminal.code} value={terminal.code}>{terminal.name}</option>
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
