"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SupportCenter from "@/app/components/support-center";
import {
  catalogRoutesForOrigin,
  catalogTerminalName,
  catalogTerminals,
} from "@/lib/route-catalog";
import { useStore } from "@/lib/store";
import { formatTime } from "@/lib/data";
import {
  clearDemoSuperAdminSession,
  saveDemoSuperAdminSession,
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

  const [apiAudit, setApiAudit] = useState<AuditEntry[]>([]);
  const [showAllAudit, setShowAllAudit] = useState(false);
  const visibleAudit = showAllAudit ? apiAudit : apiAudit.slice(0, 5);
  const [auditError, setAuditError] = useState("");
  const [loadingAudit, setLoadingAudit] = useState(false);

  useEffect(() => {
    if (!session) {
      fetch("/api/auth/me").then((r) => r.json()).then((d) => {
        if (d?.user?.terminal) {
          saveDemoSuperAdminSession({ username: d.user.full_name || "super-admin", terminalId: d.user.terminal });
        }
      }).catch(() => {});
    }
  }, [session]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    setLoadingAudit(true);
    const load = async () => {
      try {
        const response = await fetch(
          `/api/super-admin/audit?terminalId=${encodeURIComponent(session.terminalId)}&days=2`,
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
  }, [session]);

  const terminalThreads = useMemo(
    () =>
      supportThreads.filter(
        (thread) =>
          thread.terminalId === session?.terminalId &&
          thread.requesterRole === "PASSENGER"
      ),
    [supportThreads, session?.terminalId]
  );

  if (!session) return null;

  const terminalName = catalogTerminalName(session.terminalId);
  const terminalRoutes = catalogRoutesForOrigin(session.terminalId);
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
                router.replace("/sign-in");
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
              Signed in as {session.username}. This dashboard is scoped to your assigned terminal.
            </p>
          </div>
        </div>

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

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 16, alignItems: "start" }}>
          <section className="panel">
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
                {visibleAudit.map((entry) => (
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
            {apiAudit.length > 5 && (
              <button className="primary-small" onClick={() => setShowAllAudit((v) => !v)}>
                {showAllAudit ? "Show less" : "View all"}
              </button>
            )}
          </section>
          <SupportCenter mode="SUPER_ADMIN" terminalId={session.terminalId} />
        </div>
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
