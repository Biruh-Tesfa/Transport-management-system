"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function SignInPage() {
  const router = useRouter();
  const [role, setRole] = useState("driver");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [terminal, setTerminal] = useState("");
  const [fromLocation, setFromLocation] = useState("");
  const [toLocation, setToLocation] = useState("");
  const [plateNumber, setPlateNumber] = useState("");
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const body: Record<string, string> = { role, email, password };
    if (role === "super_admin") body.terminal = terminal;
    if (role === "admin") { body.from_location = fromLocation; body.to_location = toLocation; }
    if (role === "driver") body.plate_number = plateNumber;
    const res = await fetch("/api/auth/signin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) { setError("Invalid credentials"); return; }
    if (role === "driver") router.replace("/driver-page");
    else if (role === "admin") router.replace("/admin");
    else router.replace("/super-admin");
  };

  return (
    <main className="auth-screen">
      <section className="auth-message demo-login-card">
        <h1>Staff sign in</h1>
        <form className="form-fields" onSubmit={submit}>
          <label>
            <span>Role</span>
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="driver">Driver</option>
              <option value="admin">Admin</option>
              <option value="super_admin">Super Admin</option>
            </select>
          </label>
          <label><span>Email</span><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label><span>Password</span><input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          {role === "super_admin" && (
            <label><span>Terminal</span><input required value={terminal} onChange={(e) => setTerminal(e.target.value)} placeholder="Bahirdar" /></label>
          )}
          {role === "admin" && (
            <>
              <label><span>From</span><input required value={fromLocation} onChange={(e) => setFromLocation(e.target.value)} placeholder="Bahirdar" /></label>
              <label><span>To</span><input required value={toLocation} onChange={(e) => setToLocation(e.target.value)} placeholder="Gondar" /></label>
            </>
          )}
          {role === "driver" && (
            <label><span>Plate number</span><input required value={plateNumber} onChange={(e) => setPlateNumber(e.target.value)} placeholder="A-1-12345" /></label>
          )}
          {error && <p role="alert" className="login-error">{error}</p>}
          <button className="primary-button" type="submit">Sign in</button>
        </form>
      </section>
    </main>
  );
}