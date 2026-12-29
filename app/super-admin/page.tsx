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
import { signOutStaff, useStaffSession } from "@/lib/use-staff-session";
import { useStore } from "@/lib/store";
import { formatTime } from "@/lib/data";
import {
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
  route_ref: string | null;
};

function auditDayLabel(entry: AuditEntry): string {
  return entry.day_bucket === "today" ? "Today" : "Yesterday";
}

export default function SuperAdminPage() {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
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
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [auditError, setAuditError] = useState("");
  const [loadingAudit, setLoadingAudit] = useState(false);

  useEffect(() => {
    setSelectedRouteId(null);
    setShowAllAudit(false);
  }, [session?.terminalId]);

  useRouteCatalog();
  const staff = useStaffSession();
  useEffect(() => {
    if (staff.status === "none" || staff.status === "admin") router.replace("/sign-in");
  }, [router, staff.status]);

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
  const terminalRoutes = catalogRoutesForOrigin(session.terminalId)
    .slice()
    .sort((a, b) => a.destination.localeCompare(b.destination));
  const todayActions = apiAudit.filter((entry) => entry.day_bucket === "today");
  const yesterdayActions = apiAudit.filter((entry) => entry.day_bucket === "yesterday");
  const selectedRoute =
    terminalRoutes.find((route) => route.routeId === selectedRouteId) ?? null;
  const selectedRouteAudit = selectedRoute
    ? apiAudit.filter((entry) => entry.route_ref === selectedRoute.routeId)
    : [];
  const selectedTodayActions = selectedRouteAudit.filter(
    (entry) => entry.day_bucket === "today"
  );
  const selectedYesterdayActions = selectedRouteAudit.filter(
    (entry) => entry.day_bucket === "yesterday"
  );
  const visibleAudit = showAllAudit
    ? selectedRouteAudit
    : selectedRouteAudit.slice(0, 5);

  return (
    <main className="portal">
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="brand" href="/super-admin" aria-label="Super-admin dashboard">
            <span className="brand-mark"><span /></span>
            <span><strong>Menaheriya</strong><small>{terminalName} Super-admin · Demo</small></span>
          </Link>
          <nav id="staff-nav" className={menuOpen ? "primary-nav is-open" : "primary-nav"} aria-label="Main navigation">
            <Link className="nav-link" href="/">Passenger view</Link>
            <Link className="nav-link active" href="/super-admin" aria-current="page">Super Admin</Link>
          </nav>
          <div className="header-actions">
            <button
              className="logout-button"
              type="button"
              onClick={async () => {
                await signOutStaff();
                router.replace("/sign-in");
              }}
            >
              Sign out
            </button>
            <button
              type="button"
              className="nav-toggle"
              aria-label="Menu"
              aria-expanded={menuOpen}
              aria-controls="staff-nav"
              onClick={() => setMenuOpen((open) => !open)}
            >
              <span />
              <span />
              <span />
            </button>
          </div>
        </div>
      </header>

      <div className="portal-layout">
        <div className="portal-heading">
          <div>
            <p className="eyebrow">Terminal oversight</p>
            <h1>{terminalName} super-admin dashboard</h1>
            <p style={{ color: "var(--muted-foreground)", marginBottom: 0 }}>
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
            <h2>
              {selectedRoute
                ? `${selectedRoute.name} admin activity`
                : `Manage ${terminalName} routes`}
            </h2>
            <span className="status-pill">
              {selectedRoute
                ? `${selectedTodayActions.length} today · ${selectedYesterdayActions.length} yesterday`
                : `${terminalRoutes.length} routes`}
            </span>
          </div>

          {selectedRoute ? (
            <>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                <button
                  type="button"
                  className="primary-small"
                  onClick={() => {
                    setSelectedRouteId(null);
                    setShowAllAudit(false);
                  }}
                >
                  ← All routes
                </button>
                <Link className="primary-small" href={`/admin/${selectedRoute.routeId}`}>
                  Manage route
                </Link>
              </div>

              {auditError ? (
                <p className="empty-state" role="alert">{auditError}</p>
              ) : loadingAudit ? (
                <p className="empty-state" role="status">Loading activity...</p>
              ) : selectedRouteAudit.length ? (
                <div className="audit-list">
                  {visibleAudit.map((entry) => (
                    <div className="audit-row" key={entry.audit_id}>
                      <i />
                      <div>
                        <strong style={{ fontSize: 12 }}>{entry.action}</strong>
                        <span style={{ fontSize: 10, color: "var(--muted-foreground)" }}>
                          {auditDayLabel(entry)} · {formatTimeFromIso(entry.created_at)} ·{" "}
                          {entry.entity ?? "—"} · {entry.actor_label}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="empty-state">
                  No recorded admin activity for this route today or yesterday.
                </p>
              )}

              {selectedRouteAudit.length > 5 && (
                <button className="primary-small" onClick={() => setShowAllAudit((v) => !v)}>
                  {showAllAudit ? "Show less" : `View all (${selectedRouteAudit.length})`}
                </button>
              )}
            </>
          ) : (
            <>
              <p style={{ color: "var(--muted-foreground)", fontSize: 12 }}>
                Select a route to view its admin activity. Open a route dashboard to manage its
                queue and departures. Any change is recorded in this terminal&apos;s activity log.
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 }}>
                {terminalRoutes.map((route) => {
                  const actionCount = apiAudit.filter(
                    (entry) => entry.route_ref === route.routeId
                  ).length;
                  return (
                    <div
                      key={route.routeId}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: 10,
                        padding: 12,
                        border: "1px solid var(--border)",
                        borderRadius: 8,
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 140 }}>
                        <strong style={{ display: "block", fontSize: 12 }}>{route.name}</strong>
                        <small style={{ display: "block", color: "var(--muted-foreground)", fontSize: 10, marginTop: 4 }}>
                          {actionCount} activity action{actionCount === 1 ? "" : "s"} today/yesterday
                        </small>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                        <button
                          type="button"
                          className="primary-small"
                          onClick={() => {
                            setSelectedRouteId(route.routeId);
                            setShowAllAudit(false);
                          }}
                        >
                          View admin activity
                        </button>
                        <Link
                          className="primary-small"
                          href={`/admin/${route.routeId}`}
                        >
                          Manage
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        <div style={{ marginTop: 16 }}>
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
