"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SupportCenter from "@/app/components/support-center";
import {
  catalogRoutesForOrigin,
  catalogTerminalName,
  useRouteCatalog,
} from "@/lib/route-catalog";
import { useStore } from "@/lib/store";
import { formatTime } from "@/lib/data";
import {
  clearDemoSuperAdminSession,
  getDemoSuperAdminSessionServerSnapshot,
  getDemoSuperAdminSessionSnapshot,
  parseDemoSuperAdminSession,
  subscribeToDemoSuperAdminSession,
} from "@/lib/super-admin-session";

type AuditEntry = {
  audit_id: string;
  actor_label: string;
  action: string;
  entity: string | null;
  entity_id: string | null;
  reason: string | null;
  created_at: string;
  day_bucket: "today" | "yesterday";
};

function auditDayLabel(entry: AuditEntry): string {
  return entry.day_bucket === "today" ? "Today" : "Yesterday";
}

export default function SuperAdminPage() {
  useRouteCatalog();
  const router = useRouter();
  const sessionSnapshot = useSyncExternalStore(
    subscribeToDemoSuperAdminSession,
    getDemoSuperAdminSessionSnapshot,
    getDemoSuperAdminSessionServerSnapshot
  );
  const session = useMemo(
    () => parseDemoSuperAdminSession(sessionSnapshot),
    [sessionSnapshot]
  );
  const { supportThreads } = useStore();
  const catalog = useRouteCatalog();

  const [selectedTerminalId, setSelectedTerminalId] = useState<string>("");
  const [apiAudit, setApiAudit] = useState<AuditEntry[]>([]);
  const [auditError, setAuditError] = useState("");
  const [loadingAudit, setLoadingAudit] = useState(false);

  useEffect(() => {
    if (!session) router.replace("/auth_super_admin");
  }, [router, session]);

  useEffect(() => {
    if (session && !selectedTerminalId) {
      setSelectedTerminalId(session.terminalId);
    }
  }, [session, selectedTerminalId]);

  useEffect(() => {
    if (!selectedTerminalId) return;
    let active = true;
    setLoadingAudit(true);
    const load = async () => {
      try {
        const response = await fetch(
          `/api/super-admin/audit?terminalId=${encodeURIComponent(selectedTerminalId)}&days=2`,
          { cache: "no-store" }
        );
        const data = (await response.json().catch(() => null)) as { audit?: AuditEntry[]; error?: string } | null;
        if (!active) return;
        if (!response.ok) {
          throw new Error(data?.error ?? `Request failed (${response.status}).`);
        }
        setApiAudit(data?.audit ?? []);
        setAuditError("");
      } catch (error) {
        if (active) setAuditError(error instanceof Error ? error.message : "Could not load the terminal audit log.");
      } finally {
        if (active) setLoadingAudit(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [selectedTerminalId]);

  const terminalThreads = useMemo(
    () =>
      supportThreads.filter(
        (thread) =>
          thread.terminalId === selectedTerminalId &&
          thread.requesterRole === "PASSENGER"
      ),
    [supportThreads, selectedTerminalId]
  );

  if (!session) {
    return <main className="auth-screen"><p role="status">Checking demo super-admin session...</p></main>;
  }

  const allTerminals = catalog.terminals;
  const terminalName = catalogTerminalName(selectedTerminalId);
  const terminalRoutes = catalogRoutesForOrigin(selectedTerminalId);
  const todayActions = apiAudit.filter((entry) => entry.day_bucket === "today");
  const yesterdayActions = apiAudit.filter((entry) => entry.day_bucket === "yesterday");

  return (
    <main className="portal">
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="brand" href="/super-admin" aria-label="Super-admin dashboard">
            <span className="brand-mark"><span /></span>
            <span><strong>Menaheriya</strong><small>{terminalName} Super-admin · Demo</small></span>
          </Link>
          <nav className="primary-nav" aria-label="Main navigation">
            <Link className="nav-link" href="/">Passenger view</Link>
            <Link className="nav-link active" href="/super-admin" aria-current="page">Super Admin</Link>
          </nav>
          <div className="header-actions">
            <button
              className="logout-button"
              type="button"
              onClick={() => {
                clearDemoSuperAdminSession();
                router.replace("/auth_super_admin");
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <div className="portal-layout">
        <div className="portal-heading">
          <div>
            <p className="eyebrow">Terminal oversight</p>
            <h1>{terminalName} super-admin dashboard</h1>
            <p style={{ color: "#697188", marginBottom: 0 }}>
              Signed in as {session.username}. This dashboard is scoped to the selected terminal.
            </p>
          </div>
        </div>

        {/* Terminal Partition Selector */}
        <section className="panel" style={{ marginTop: 16 }}>
          <div className="panel-head-row">
            <h2>Select Terminal</h2>
            <span className="status-pill">{allTerminals.length} terminals</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
            {allTerminals.map((terminal) => (
              <button
                key={terminal.code}
                type="button"
                onClick={() => setSelectedTerminalId(terminal.code)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: 12,
                  border: `1px solid ${selectedTerminalId === terminal.code ? "#7186bd" : "#e1e5ed"}`,
                  borderRadius: 8,
                  background: selectedTerminalId === terminal.code ? "#f1f5ff" : "#fff",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <div>
                  <strong style={{ fontSize: 12 }}>{terminal.name}</strong>
                  <p style={{ margin: "2px 0 0", fontSize: 10, color: "#778096" }}>{terminal.nameAm}</p>
                </div>
                {selectedTerminalId === terminal.code && (
                  <span style={{ color: "#7186bd", fontSize: 14 }}>✓</span>
                )}
              </button>
            ))}
          </div>
        </section>

        <div className="metric-grid">
          <div className="metric-card"><span>Actions today</span><strong>{todayActions.length}</strong><em>Changes made today</em></div>
          <div className="metric-card"><span>Actions yesterday</span><strong>{yesterdayActions.length}</strong><em>Changes made yesterday</em></div>
          <div className="metric-card"><span>Passenger complaints</span><strong>{terminalThreads.length}</strong><em>Demo conversations</em></div>
          <div className="metric-card"><span>Open complaints</span><strong>{terminalThreads.filter((thread) => thread.status === "OPEN").length}</strong><em>Awaiting review</em></div>
        </div>

        <section className="panel" style={{ marginTop: 16 }}>
          <div className="panel-head-row">
            <h2>Manage {terminalName} routes</h2>
            <span className="status-pill">{terminalRoutes.length} routes</span>
          </div>
          <p style={{ color: "#697188", fontSize: 12 }}>
            Open a route dashboard to manage its queue and departures. Any change is recorded in this terminal&apos;s activity log.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
            {terminalRoutes.map((route) => (
              <div
                key={route.routeId}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: 12,
                  border: "1px solid #e1e5ed",
                  borderRadius: 8,
                }}
              >
                <strong style={{ fontSize: 12 }}>{route.name}</strong>
                <Link className="primary-small" href={`/admin/${route.routeId}`}>Manage</Link>
              </div>
            ))}
          </div>
        </section>

        <section className="panel" style={{ marginTop: 16 }}>
          <div className="panel-head-row">
            <h2>{terminalName} admin activity</h2>
            <span className="status-pill">{todayActions.length} today · {yesterdayActions.length} yesterday</span>
          </div>
          {auditError ? (
            <p className="empty-state" role="alert">{auditError}</p>
          ) : loadingAudit ? (
            <p className="empty-state" role="status">Loading activity...</p>
          ) : apiAudit.length ? (
            <div className="audit-list">
              {apiAudit.map((entry) => (
                <div className="audit-row" key={entry.audit_id}>
                  <i />
                  <div>
                    <strong style={{ fontSize: 12 }}>{entry.action}</strong>
                    <span style={{ fontSize: 10, color: "#9299a7" }}>
                      {auditDayLabel(entry)} · {formatTimeFromIso(entry.created_at)} ·{" "}
                      {entry.entity ?? "—"} · {entry.actor_label}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="empty-state">No recorded actions for this terminal today or yesterday.</p>
          )}
        </section>

        <SupportCenter
          key={selectedTerminalId}
          mode="SUPER_ADMIN"
          terminalId={selectedTerminalId}
        />
      </div>
    </main>
  );
}

function formatTimeFromIso(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Addis_Ababa",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  const [hour, minute] = parts.split(":").map(Number);
  return formatTime(hour, minute);
}
