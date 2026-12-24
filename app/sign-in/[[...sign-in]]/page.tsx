"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const TERMINALS = ["ADDIS_ABABA","BAHIRDAR","DEBRE_BIRHAN","DESSIE","GONDAR","DEBRE_MARKOS","MEKELLE","WERETA"];

export default function SignInPage() {
  const router = useRouter();
  const [role, setRole] = useState("driver");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [terminal, setTerminal] = useState("BAHIRDAR");
  const [fromLocation, setFromLocation] = useState("BAHIRDAR");
  const [toLocation, setToLocation] = useState("GONDAR");
  const [plateNumber, setPlateNumber] = useState("");
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const body: Record<string, string> = { role, email, password };
    if (role === "super_admin") body.terminal = terminal;
    if (role === "admin") { body.from_location = fromLocation; body.to_location = toLocation; }
    if (role === "driver") body.plate_number = plateNumber;
    const res = await fetch("/api/auth/signin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) { setError("Invalid credentials"); return; }
    if (role === "driver") router.replace("/driver-page");
    else if (role === "admin") router.replace("/admin");
    else router.replace("/super-admin");
  };

  const box = (r: string, label: string) => (
    <button type="button" onClick={() => setRole(r)} style={{ flex: 1, padding: 16, border: role === r ? "2px solid #2563eb" : "1px solid #ccc", borderRadius: 8, background: role === r ? "#eff6ff" : "#fff", cursor: "pointer" }}>
      {label}
    </button>
  );

  return (
    <main className="auth-screen">
      <section className="auth-message demo-login-card">
        <h1>Staff sign in</h1>
        <div style={{ display: "flex", gap: 12, marginBottom: 16 }}>
          {box("driver", "Driver")}
          {box("admin", "Admin")}
          {box("super_admin", "Super Admin")}
        </div>
        <form className="form-fields" onSubmit={submit}>
          {role !== "driver" && (
            <>
              <label><span>Email</span><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
              <label><span>Password</span><input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            </>
          )}
          {role === "super_admin" && (
            <label><span>Terminal</span>
              <select value={terminal} onChange={(e) => setTerminal(e.target.value)}>
                {TERMINALS.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          )}
          {role === "admin" && (
            <>
              <label><span>From</span>
                <select value={fromLocation} onChange={(e) => setFromLocation(e.target.value)}>
                  {TERMINALS.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <label><span>To</span>
                <select value={toLocation} onChange={(e) => setToLocation(e.target.value)}>
                  {TERMINALS.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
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