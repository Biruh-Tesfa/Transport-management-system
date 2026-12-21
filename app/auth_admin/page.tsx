"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createDemoAdminSession,
  demoAdminOrigins,
  saveDemoAdminSession,
} from "@/lib/admin-session";
import { type TerminalId } from "@/lib/data";
import {
  catalogRoutesForOrigin,
  catalogTerminalName,
  useRouteCatalog,
} from "@/lib/route-catalog";

export default function AuthAdminPage() {
  useRouteCatalog();
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const origins = demoAdminOrigins();
  const [origin, setOrigin] = useState<TerminalId>(origins[0]?.id ?? "");
  const [destination, setDestination] = useState("");
  const [error, setError] = useState("");

  const destinations = catalogRoutesForOrigin(origin);
  const effectiveDestination = destinations.some(
    (route) => route.destinationTerminalId === destination
  )
    ? destination
    : destinations[0]?.destinationTerminalId ?? "";

  const handleOriginChange = (nextOrigin: TerminalId) => {
    const nextDestinations = catalogRoutesForOrigin(nextOrigin);
    setOrigin(nextOrigin);
    setDestination(nextDestinations[0]?.destinationTerminalId ?? "");
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const session = createDemoAdminSession(
      username,
      origin,
      effectiveDestination
    );
    if (!password.trim() || !session) {
      setError("Enter a username and password, then choose a valid route.");
      return;
    }

    saveDemoAdminSession(session);
    router.replace("/admin");
  };

  return (
    <main className="auth-screen">
      <section className="auth-message demo-login-card">
        <p className="eyebrow dark">Staff access · Demo</p>
        <h1>Admin sign in</h1>
        <p>
          Choose your origin terminal and destination. This demo accepts any
          non-empty username and password; it does not verify credentials.
        </p>

        <form className="form-fields" onSubmit={handleSubmit}>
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
          <label>
            <span>Origin terminal</span>
            <select
              value={origin}
              onChange={(event) => handleOriginChange(event.target.value)}
            >
              {origins.map((terminal) => (
                <option key={terminal.id} value={terminal.id}>
                  {terminal.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>To / destination</span>
            <select
              value={effectiveDestination}
              onChange={(event) => setDestination(event.target.value)}
            >
              {destinations.map((route) => (
                <option key={route.routeId} value={route.destinationTerminalId}>
                  {catalogTerminalName(route.destinationTerminalId)}
                </option>
              ))}
            </select>
          </label>
          {error ? <p role="alert" className="login-error">{error}</p> : null}
          <button className="primary-button" type="submit">
            Continue to operations
          </button>
        </form>
        <p style={{ marginTop: 16, fontSize: 13 }}>
          Terminal supervisor? <Link href="/auth_super_admin">Sign in here</Link>
        </p>
      </section>
    </main>
  );
}
