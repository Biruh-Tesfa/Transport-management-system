"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import SupportCenter from "@/app/components/support-center";
import {
  catalogRoutesForOrigin,
  catalogTerminalName,
  useRouteCatalog,
} from "@/lib/route-catalog";
import { useStore } from "@/lib/store";
import {
  clearDemoSuperAdminSession,
  getDemoSuperAdminSessionServerSnapshot,
  getDemoSuperAdminSessionSnapshot,
  parseDemoSuperAdminSession,
  subscribeToDemoSuperAdminSession,
} from "@/lib/super-admin-session";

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
  const { audit, supportThreads } = useStore();

  useEffect(() => {
    if (!session) router.replace("/auth_super_admin");
  }, [router, session]);

  const terminalAudit = useMemo(
    () => audit.filter((entry) => entry.terminalId === session?.terminalId),
    [audit, session?.terminalId]
  );
  const terminalThreads = useMemo(
    () =>
      supportThreads.filter(
        (thread) =>
          thread.terminalId === session?.terminalId &&
          thread.requesterRole === "PASSENGER"
      ),
    [supportThreads, session?.terminalId]
  );

  if (!session) {
    return <main className="auth-screen"><p role="status">Checking demo super-admin session...</p></main>;
  }

  const terminalName = catalogTerminalName(session.terminalId);
  const terminalRoutes = catalogRoutesForOrigin(session.terminalId);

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
            <p className="eyebrow">Terminal oversight · Demo data</p>
            <h1>{terminalName} super-admin dashboard</h1>
            <p style={{ color: "#697188", marginBottom: 0 }}>
              Signed in as {session.username}. This dashboard is scoped to the selected terminal.
            </p>
          </div>
        </div>

        <div className="metric-grid">
          <div className="metric-card"><span>Recorded admin actions</span><strong>{terminalAudit.length}</strong><em>Across this terminal’s routes</em></div>
          <div className="metric-card"><span>Passenger complaints</span><strong>{terminalThreads.filter((thread) => thread.requesterRole === "PASSENGER").length}</strong><em>Demo conversations</em></div>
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
            <span className="status-pill">{terminalAudit.length} actions</span>
          </div>
          {terminalAudit.length ? (
            <div className="audit-list">
              {terminalAudit.map((entry) => (
                <div className="audit-row" key={`${entry.id}-${entry.actor}`}>
                  <i />
                  <div>
                    <strong style={{ fontSize: 12 }}>{entry.action}</strong>
                    <span style={{ fontSize: 10, color: "#9299a7" }}>
                      {entry.actor} · {entry.routeLabel} · {entry.time}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="empty-state">No recorded actions for this terminal yet.</p>
          )}
        </section>

        <SupportCenter
          mode="SUPER_ADMIN"
          terminalId={session.terminalId}
        />
      </div>
    </main>
  );
}
