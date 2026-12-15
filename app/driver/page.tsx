"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useStore } from "@/lib/store";

const DRIVER_SESSION_KEY = "menaheriya-demo-driver";

export default function DriverSignInPage() {
  const router = useRouter();
  const { vehicles } = useStore();
  const [plateNumber, setPlateNumber] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const vehicle = vehicles.find(
      (entry) =>
        entry.plateNumber.toUpperCase() === plateNumber.trim().toUpperCase()
    );
    if (!vehicle) {
      setError("No vehicle with that plate number is registered.");
      return;
    }
    if (!username.trim() || !password.trim()) {
      setError("Enter a username and password.");
      return;
    }

    sessionStorage.setItem(
      DRIVER_SESSION_KEY,
      JSON.stringify({
        username: username.trim(),
        vehicleId: vehicle.vehicleId,
        plateNumber: vehicle.plateNumber,
      })
    );
    router.replace("/driver-page");
  };

  return (
    <main className="auth-screen">
      <section className="auth-message demo-login-card">
        <p className="eyebrow dark">Driver access · Demo</p>
        <h1>Driver sign in</h1>
        <p>
          Enter your registered vehicle plate, username, and password. Demo
          credentials are not verified; the password is not saved.
        </p>
        <form className="form-fields" onSubmit={handleSubmit}>
          <label>
            <span>Vehicle plate number</span>
            <input
              autoComplete="off"
              required
              value={plateNumber}
              onChange={(event) => setPlateNumber(event.target.value)}
              placeholder="AA-3-91462"
            />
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
          <button className="primary-button" type="submit">
            Open my manifest
          </button>
        </form>
        <p style={{ marginTop: 16, fontSize: 12 }}>
          <Link href="/">Return to passenger booking</Link>
        </p>
      </section>
    </main>
  );
}
