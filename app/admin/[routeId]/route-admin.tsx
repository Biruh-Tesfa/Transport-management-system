"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useStore } from "@/lib/store";
import { formatTime, getRoute, TERMINAL_NAMES, type VehicleType } from "@/lib/data";
import type { TripStatus } from "@/lib/data";
import DemoLogoutButton from "@/app/components/demo-logout-button";
import { useDemoAdminSession } from "@/app/components/use-demo-admin-session";
import {
  clearDemoSuperAdminSession,
  useDemoSuperAdminSession,
} from "@/lib/super-admin-session";

function periodFor(h: number): string {
  if (h >= 1 && h <= 11)  return "ጠዋት";
  if (h >= 12 && h <= 17) return "ቀን";
  if (h >= 18 && h <= 21) return "ማታ";
  return "ሌሊት";
}

function statusClass(s: TripStatus) {
  if (s === "OPEN")      return "status-pill green";
  if (s === "DELAYED")   return "status-pill amber";
  if (s === "FULL")      return "status-pill amber";
  if (s === "CANCELLED") return "status-pill red";
  return "status-pill";
}

type ModalKind =
  | { kind: "addVehicle" }
  | { kind: "assign"; tripId: string }
  | { kind: "swap";   tripId: string }
  | { kind: "delay";  tripId: string }
  | { kind: "cancel"; tripId: string }
  | { kind: "walkin" }
  | { kind: "addTrip"; travelDay: "today" | "tomorrow" }
  | null;

export default function RouteAdminClient({ routeId }: { routeId: string }) {
  const route = getRoute(routeId);
  const store = useStore();
  const { trips, audit } = store;
  const router = useRouter();

  const adminSession = useDemoAdminSession();
  const superAdminSession = useDemoSuperAdminSession();
  const adminAccess = adminSession?.routeId === routeId;
  const superAdminAccess =
    Boolean(route) && superAdminSession?.terminalId === route?.originTerminalId;
  const [activeTab, setActiveTab] = useState<"today" | "tomorrow">("today");
  const [modal, setModal] = useState<ModalKind>(null);
  const [flash, setFlash] = useState("");
  const [flashError, setFlashError] = useState("");
  const [assignVehicleId, setAssignVehicleId] = useState("");
  const [assignFare, setAssignFare] = useState("");
  const [swapVehicleId, setSwapVehicleId] = useState("");
  const [swapReason, setSwapReason] = useState("BREAKDOWN");
  const [delayMin, setDelayMin] = useState("30");
  const [cancelReason, setCancelReason] = useState("");
  const [walkinName, setWalkinName] = useState("");
  const [walkinPhone, setWalkinPhone] = useState("");
  const [walkinQty, setWalkinQty] = useState(1);
  const [walkinTripId, setWalkinTripId] = useState("");
  const [newHour, setNewHour] = useState("6");
  const [newMinute, setNewMinute] = useState("0");
  const [newPlate, setNewPlate] = useState("");
  const [newType, setNewType] = useState<VehicleType>("BUS");
  const [newCapacity, setNewCapacity] = useState("45");
  const [newMahberat, setNewMahberat] = useState("");
  const [newDriverName, setNewDriverName] = useState("");
  const [newDriverPhone, setNewDriverPhone] = useState("");
  const [driverAgreed, setDriverAgreed] = useState(false);

  useEffect(() => {
    if (adminAccess || superAdminAccess) return;
    if (superAdminSession) {
      router.replace("/super-admin");
    } else if (!adminSession) {
      router.replace("/auth_admin");
    } else {
      router.replace(`/admin/${adminSession.routeId}`);
    }
  }, [adminAccess, adminSession, routeId, router, superAdminAccess, superAdminSession]);

  if (!route) {
    return (
      <main className="portal">
        <div className="portal-layout">
          <h1>Route not found</h1>
          <Link href="/admin">Back to my terminal dashboard</Link>
        </div>
      </main>
    );
  }

  if (!adminAccess && !superAdminAccess) {
    return <main className="auth-screen"><p role="status">Loading terminal dashboard...</p></main>;
  }

  const actorName = superAdminAccess
    ? superAdminSession?.username ?? "Terminal super-admin"
    : adminSession?.username ?? "Terminal admin";
  const showOk  = (m: string) => { setFlash(m);      setTimeout(() => setFlash(""),      4000); };
  const showErr = (m: string) => { setFlashError(m); setTimeout(() => setFlashError(""), 6000); };

  const routeTrips     = trips.filter((t) => t.routeId === routeId);
  const todayTrips     = routeTrips.filter((t) => t.travelDay === "today");
  const tomorrowTrips  = routeTrips.filter((t) => t.travelDay === "tomorrow");
  const displayTrips   = activeTab === "today" ? todayTrips : tomorrowTrips;

  const routeVehicles = store.getRouteVehicles(routeId);
  const queuedVehicles = routeVehicles
    .filter((v) => v.queueStatus === "WAITING" && !v.removedFromQueue)
    .sort((a, b) => a.queuePosition - b.queuePosition);
  const maintenanceVehicles = routeVehicles.filter((vehicle) => vehicle.queueStatus === "MAINTENANCE");
  const offQueueVehicles = routeVehicles.filter(
    (vehicle) => vehicle.queueStatus === "OFF_QUEUE" && !vehicle.removedFromQueue
  );

  const routeAudit = audit.filter(
    (a) =>
      a.terminalId === route.originTerminalId &&
      (a.routeLabel === route.name ||
        a.routeLabel === "SUPERVISOR" ||
        a.routeLabel === "TERMINAL SUPPORT")
  );

  // ── handlers ───────────────────────────────────────────────────────────────

  const handleAddVehicle = () => {
    const capacity = Number.parseInt(newCapacity, 10);
    if (!driverAgreed) {
      showErr("Call the driver outside the app and record a vehicle only after they agree.");
      return;
    }
    if (!newDriverName.trim() || !newDriverPhone.trim() || !newPlate.trim() || !newMahberat.trim() || !capacity || capacity < 1) {
      showErr("Enter the driver's name and phone, plate, Mahberat, and valid seat capacity.");
      return;
    }

    const error = store.addVehicle(
      {
        plateNumber: newPlate.trim().toUpperCase(),
        type: newType,
        seatCapacity: capacity,
        mahberat: newMahberat.trim(),
        queueStatus: "OFF_QUEUE",
        driverName: newDriverName.trim(),
        driverPhone: newDriverPhone.trim(),
      },
      routeId,
      actorName
    );
    if (error) {
      showErr(error);
      return;
    }

    showOk(`${newPlate.trim().toUpperCase()} added to the queue. Assign a departure when ready.`);
    setModal(null);
    setNewDriverName("");
    setNewDriverPhone("");
    setNewPlate("");
    setNewType("BUS");
    setNewCapacity("45");
    setNewMahberat("");
    setDriverAgreed(false);
  };

  const handleQueueVehicle = (vehicleId: string) => {
    const error = store.addVehicleToQueue(routeId, vehicleId, actorName);
    if (error) {
      showErr(error);
      return;
    }
    showOk("Driver added to the end of this terminal's queue. Assign a departure next.");
  };

  const handleAssign = () => {
    if (modal?.kind !== "assign" || !assignVehicleId) return;
    const fare = parseFloat(assignFare);
    if (!fare || fare <= 0) { showErr("Enter a valid fare."); return; }
    const err = store.assignVehicle(modal.tripId, assignVehicleId, fare, actorName);
    if (err) { showErr(err); return; }
    const v = routeVehicles.find((x) => x.vehicleId === assignVehicleId);
    showOk(`${v?.plateNumber} assigned. Trip is now OPEN for booking.`);
    setModal(null); setAssignVehicleId(""); setAssignFare("");
  };

  const handleAddTrip = () => {
    if (modal?.kind !== "addTrip") return;
    const h = parseInt(newHour, 10);
    const m = parseInt(newMinute, 10);
    if (isNaN(h) || h < 0 || h > 23 || isNaN(m) || m < 0 || m > 59) { showErr("Enter a valid time."); return; }
    store.addTripForRoute(routeId, modal.travelDay, h, m, periodFor(h), actorName);
    showOk(`Trip slot added for ${formatTime(h, m)} (${modal.travelDay}). Assign a vehicle to open it.`);
    setModal(null); setNewHour("6"); setNewMinute("0");
  };

  const handleSwap = () => {
    if (modal?.kind !== "swap" || !swapVehicleId) return;
    const err = store.swapVehicle(modal.tripId, swapVehicleId, swapReason, actorName);
    if (err) { showErr(err); return; }
    showOk(`Swap done. SMS alerts queued.`);
    setModal(null); setSwapVehicleId(""); setSwapReason("BREAKDOWN");
  };

  const handleDelay = () => {
    if (modal?.kind !== "delay") return;
    const mins = parseInt(delayMin, 10);
    if (!mins || mins < 1) { showErr("Enter a valid delay."); return; }
    store.setDelay(modal.tripId, mins, actorName);
    showOk(`Delay set. SMS dispatched.`);
    setModal(null);
  };

  const handleCancel = () => {
    if (modal?.kind !== "cancel" || !cancelReason.trim()) return;
    store.cancelTrip(modal.tripId, cancelReason, actorName);
    showOk(`Trip cancelled. Auto-refunds queued.`);
    setModal(null); setCancelReason("");
  };

  const handleWalkin = () => {
    if (!walkinTripId || !walkinName.trim() || !walkinPhone.trim()) return;
    const err = store.issueWalkinTicket(walkinTripId, walkinName, walkinPhone, walkinQty, actorName);
    if (err) { showErr(err); return; }
    showOk(`Walk-in ticket issued for ${walkinName}.`);
    setModal(null); setWalkinName(""); setWalkinPhone(""); setWalkinQty(1); setWalkinTripId("");
  };

  const handleRemoveTrip = (tripId: string) => {
    store.removeTripSlot(tripId, actorName);
    showOk("Trip slot removed and vehicle returned to queue.");
  };

  // ── render ─────────────────────────────────────────────────────────────────

  return (
    <main className="portal">
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="brand" href={superAdminAccess ? "/super-admin" : "/admin"} aria-label={`${route.name} admin dashboard`}>
            <span className="brand-mark"><span /></span>
            <span><strong>Menaheriya</strong><small>{route.name} {superAdminAccess ? "Super-admin" : "Admin"}</small></span>
          </Link>
          <nav className="primary-nav" aria-label="Main navigation">
            <Link className="nav-link" href="/passanger">Passenger view</Link>
            {superAdminAccess ? (
              <Link className="nav-link active" href="/super-admin">Super Admin</Link>
            ) : (
              <Link className="nav-link active" href="/admin">My dashboard</Link>
            )}
          </nav>
          <div className="header-actions">
            {superAdminAccess ? (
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
            ) : <DemoLogoutButton />}
          </div>
        </div>
      </header>

      <div className="portal-layout">
        <div className="portal-heading">
          <div>
            <p className="eyebrow">{route.name} · {route.destinationAm} · {route.distanceKm} km</p>
            <h1>{actorName} — Terminal Operations</h1>
          </div>
        </div>

        {flash     && <div role="status" style={{ background:"#eaf7f1",border:"1px solid #9fd8c0",borderRadius:8,padding:"10px 16px",marginBottom:14,color:"#1f6947",fontSize:13,fontWeight:700 }}>✓ {flash}</div>}
        {flashError && <div role="alert"  style={{ background:"#fdeaea",border:"1px solid #f9b4b4",borderRadius:8,padding:"10px 16px",marginBottom:14,color:"#a33e3e",fontSize:13,fontWeight:700 }}>⚠ {flashError}</div>}

        <div className="metric-grid">
          <div className="metric-card">
            <span>Today's vehicles</span>
            <strong>{todayTrips.filter((t) => t.vehicleId && t.status !== "CANCELLED").length}</strong>
            <em>{todayTrips.reduce((s, t) => s + (t.vehicleId ? t.totalSeats : 0), 0)} total seats</em>
          </div>
          <div className="metric-card">
            <span>Tickets sold today</span>
            <strong>{todayTrips.reduce((s, t) => s + t.paidSeats, 0)}</strong>
            <em>{todayTrips.filter((t) => t.status === "DELAYED").length} delayed</em>
          </div>
          <div className="metric-card">
            <span>Tomorrow's vehicles</span>
            <strong>{tomorrowTrips.filter((t) => t.vehicleId && t.status !== "CANCELLED").length}</strong>
            <em style={{ color: tomorrowTrips.filter((t) => !t.vehicleId).length > 0 ? "#a33e3e" : "#289167" }}>
              {tomorrowTrips.filter((t) => !t.vehicleId).length} unassigned
            </em>
          </div>
          <div className="metric-card">
            <span>Default fares</span>
            <strong>{route.defaultFareBus} ETB</strong>
            <em>Bus · {route.defaultFareMinibus} ETB Minibus</em>
          </div>
        </div>

        {/* day tabs */}
        <div style={{ display:"flex", gap:8, marginBottom:12 }}>
          {(["today","tomorrow"] as const).map((day) => {
            const count = (day === "today" ? todayTrips : tomorrowTrips).filter((t) => !t.vehicleId).length;
            return (
              <button key={day} onClick={() => setActiveTab(day)} style={{ position:"relative",height:38,border:"1px solid",borderRadius:7,padding:"0 18px",fontWeight:800,cursor:"pointer",background:activeTab===day?"#17213a":"#fff",color:activeTab===day?"#fff":"#6b7280",borderColor:activeTab===day?"#17213a":"#d1d5db" }}>
                {day === "today" ? "Today" : "Tomorrow"}
                {count > 0 && <span style={{ position:"absolute",top:-6,right:-6,background:"#dc2626",color:"#fff",borderRadius:"50%",width:18,height:18,fontSize:10,display:"grid",placeItems:"center",fontWeight:900 }}>{count}</span>}
              </button>
            );
          })}
          <button className="primary-small" style={{ marginLeft:"auto" }} onClick={() => setModal({ kind:"addTrip", travelDay:activeTab })}>
            + Add {activeTab === "today" ? "today's" : "tomorrow's"} departure
          </button>
        </div>

        <div className="portal-grid">
          {/* trips table */}
          <section className="panel">
            <div className="panel-head-row">
              <h2>{route.name} · {activeTab === "today" ? "Today" : "Tomorrow"}</h2>
              <span className="status-pill">{displayTrips.length} trip{displayTrips.length !== 1 ? "s" : ""}</span>
            </div>

            {displayTrips.length === 0 ? (
              <div className="empty-state">
                <p>No trips scheduled yet for {activeTab}.</p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="ops-table">
                  <thead>
                    <tr><th>Time</th><th>Vehicle</th><th>Seats</th><th>Fare</th><th>Status</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {displayTrips
                      .sort((a, b) => a.launchHour * 60 + a.launchMinute - (b.launchHour * 60 + b.launchMinute))
                      .map((t) => {
                        const v = routeVehicles.find((x) => x.vehicleId === t.vehicleId);
                        const unassigned = !t.vehicleId;
                        const occupied = t.paidSeats + t.lockedSeats;
                        return (
                          <tr key={t.tripId} style={{ opacity: t.status === "CANCELLED" ? 0.45 : 1 }}>
                            <td>
                              <strong>{formatTime(t.launchHour, t.launchMinute)}</strong>{" "}
                              <span style={{ color:"#9299a8",fontSize:10 }}>{t.periodLabel}</span>
                              {t.autoAssigned && <span style={{ display:"block",fontSize:9,color:"#2563eb",fontWeight:700 }}>AUTO</span>}
                            </td>
                            <td>
                              {unassigned
                                ? <span style={{ color:"#dc2626",fontWeight:700,fontSize:11 }}>Not assigned</span>
                                : <><strong style={{ fontSize:12 }}>{v?.plateNumber}</strong><br/><span style={{ color:"#9299a8",fontSize:10 }}>{v?.type==="BUS"?"Bus":"Minibus"} · {v?.seatCapacity} seats · {v?.mahberat}</span></>
                              }
                            </td>
                            <td>
                              {!unassigned
                                ? <><strong style={{ color:t.remainingSeats===0?"#d98028":"#289167",fontSize:13 }}>{t.remainingSeats}</strong><span style={{ color:"#9299a8",fontSize:10 }}> / {t.totalSeats}</span><div style={{ fontSize:9,color:"#6b7280",marginTop:2 }}>{t.paidSeats} paid · {t.lockedSeats} locked</div></>
                                : <span style={{ color:"#aaa" }}>—</span>
                              }
                            </td>
                            <td><strong style={{ fontSize:12 }}>{unassigned?"—":`${t.fareEtb} ETB`}</strong></td>
                            <td>
                              {unassigned
                                ? <span className="status-pill red">UNASSIGNED</span>
                                : <span className={statusClass(t.status)}>{t.status}{t.status==="DELAYED"&&t.delayMinutes?` +${t.delayMinutes}m`:""}</span>
                              }
                            </td>
                            <td>
                              <div style={{ display:"flex",gap:4,flexWrap:"wrap" }}>
                                {unassigned && t.status !== "CANCELLED" && (
                                  <button className="primary-small" style={{ fontSize:10,height:28,padding:"0 8px" }} onClick={() => { setAssignVehicleId(""); setAssignFare(String(route.defaultFareBus)); setModal({ kind:"assign", tripId:t.tripId }); }}>Assign</button>
                                )}
                                {unassigned && occupied === 0 && t.status !== "CANCELLED" && (
                                  <button className="danger-small" style={{ fontSize:10,height:28,padding:"0 7px" }} onClick={() => handleRemoveTrip(t.tripId)}>Remove</button>
                                )}
                                {!unassigned && t.status !== "CANCELLED" && t.status !== "DEPARTED" && (
                                  <>
                                    <button className="checkin-button" style={{ fontSize:10,height:28,padding:"0 7px" }} onClick={() => { setSwapVehicleId(""); setModal({ kind:"swap", tripId:t.tripId }); }}>Swap</button>
                                    <button className="checkin-button" style={{ fontSize:10,height:28,padding:"0 7px" }} onClick={() => { setDelayMin("30"); setModal({ kind:"delay", tripId:t.tripId }); }}>Delay</button>
                                    <button className="danger-small"   style={{ fontSize:10,height:28,padding:"0 7px" }} onClick={() => { setCancelReason(""); setModal({ kind:"cancel", tripId:t.tripId }); }}>Cancel</button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* sidebar */}
          <aside>
            <section className="panel">
              <div className="panel-head-row">
                <h2>{TERMINAL_NAMES[route.originTerminalId]} vehicle queue</h2>
                <button
                  className="primary-small"
                  type="button"
                  onClick={() => setModal({ kind: "addVehicle" })}
                >
                  + Add vehicle
                </button>
              </div>
              <p style={{ fontSize:11,color:"#9299a8",marginTop:0 }}>
                Contact drivers outside the app and add only those who agree to join this queue.
              </p>
              {queuedVehicles.length === 0
                ? <p style={{ fontSize:12,color:"#a33e3e" }}>No vehicles are waiting in this route queue.</p>
                : queuedVehicles.slice(0, 6).map((v, idx) => (
                    <div className="queue-item" key={v.vehicleId}>
                      <span className="queue-number">{idx + 1}</span>
                      <div>
                        <strong>{v.plateNumber}</strong>
                        <span>{v.type==="BUS"?"Bus":"Minibus"} · {v.seatCapacity} seats</span>
                        <span style={{ fontSize:9,color:"#6b7280",display:"block" }}>{v.mahberat}</span>
                      </div>
                      <div className="queue-actions">
                        <button className="icon-small" aria-label={`Move ${v.plateNumber} up`} disabled={idx === 0} onClick={() => store.moveVehicleUp(routeId, v.vehicleId, actorName)}>↑</button>
                        <button className="icon-small" aria-label={`Move ${v.plateNumber} down`} disabled={idx === queuedVehicles.length - 1} onClick={() => store.moveVehicleDown(routeId, v.vehicleId, actorName)}>↓</button>
                        <button className="icon-small" title="Maintenance hold" onClick={() => store.setMaintenance(routeId, v.vehicleId, actorName)} style={{ color: "#a33e3e" }}>⚠</button>
                      </div>
                    </div>
                  ))
              }
              {queuedVehicles.length > 6 && <p style={{ fontSize:11,color:"#6b7280",marginTop:6 }}>+{queuedVehicles.length-6} more in queue</p>}
              {offQueueVehicles.length ? (
                <div style={{ marginTop: 16, paddingTop: 12, borderTop: "1px solid #e6e9ef" }}>
                  <strong style={{ display: "block", fontSize: 12, marginBottom: 8 }}>Agreed drivers not in queue</strong>
                  {offQueueVehicles.map((vehicle) => (
                    <div className="queue-item" key={vehicle.vehicleId}>
                      <span className="queue-number">+</span>
                      <div>
                        <strong>{vehicle.driverName || vehicle.plateNumber}</strong>
                        <span>{vehicle.plateNumber} · {vehicle.type === "BUS" ? "Bus" : "Minibus"} · {vehicle.seatCapacity} seats</span>
                        <span style={{ fontSize: 10, color: "#6b7280", display: "block" }}>{vehicle.mahberat}</span>
                        {vehicle.driverPhone ? (
                          <a href={`tel:${vehicle.driverPhone}`} style={{ fontSize: 10 }}>Call {vehicle.driverPhone}</a>
                        ) : null}
                      </div>
                      <button className="checkin-button" onClick={() => handleQueueVehicle(vehicle.vehicleId)}>Add to queue</button>
                    </div>
                  ))}
                </div>
              ) : null}
              {maintenanceVehicles.map((vehicle) => (
                <div className="queue-item" key={vehicle.vehicleId}>
                  <span className="queue-number">!</span>
                  <div>
                    <strong>{vehicle.plateNumber}</strong>
                    <span>Maintenance · {vehicle.type === "BUS" ? "Bus" : "Minibus"} · {vehicle.seatCapacity} seats</span>
                  </div>
                  <button className="checkin-button" onClick={() => store.clearMaintenance(routeId, vehicle.vehicleId, actorName)}>Return to queue</button>
                </div>
              ))}
            </section>

            <section className="panel" style={{ marginTop:12 }}>
              <div className="panel-head-row"><h2>Route audit log</h2></div>
              <div className="audit-list">
                {routeAudit.slice(0, 10).map((a) => (
                  <div className="audit-row" key={a.id}>
                    <i />
                    <div>
                      <strong style={{ fontSize:11 }}>{a.action}</strong>
                      <span style={{ fontSize:10,color:"#9299a7" }}>{a.actor} · {a.time}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </aside>
        </div>
      </div>

      {/* ── Modals ──────────────────────────────────────────────────────────── */}
      {modal && (
        <div className="booking-overlay" role="dialog" aria-modal="true">
          <button className="overlay-backdrop" onClick={() => setModal(null)} aria-label="Close" />
          <aside className="booking-panel" style={{ maxWidth:420 }}>
            <div className="panel-head" style={{ marginBottom:20 }}>
              <h2 style={{ margin:0,fontSize:18 }}>
                {modal.kind==="assign"  && "Assign vehicle"}
                {modal.kind==="addVehicle" && "Record agreed driver"}
                {modal.kind==="addTrip" && `Add departure — ${modal.travelDay}`}
                {modal.kind==="swap"    && "Swap vehicle"}
                {modal.kind==="delay"   && "Set delay"}
                {modal.kind==="cancel"  && "Cancel trip"}
                {modal.kind==="walkin"  && "Walk-in ticket"}
              </h2>
              <button className="close-button" onClick={() => setModal(null)} aria-label="Close">×</button>
            </div>

            {modal.kind === "addVehicle" && (
              <div className="form-fields">
                <p style={{ fontSize:12,color:"#697188" }}>
                  Call the driver outside this app first. Add the vehicle only after the driver agrees to join this queue.
                </p>
                <label><span>Driver name</span><input required value={newDriverName} onChange={(event) => setNewDriverName(event.target.value)} /></label>
                <label><span>Driver phone</span><input required inputMode="tel" value={newDriverPhone} onChange={(event) => setNewDriverPhone(event.target.value)} /></label>
                {newDriverPhone.trim() ? (
                  <a className="checkin-button" href={`tel:${newDriverPhone.trim()}`}>
                    Call driver now
                  </a>
                ) : null}
                <label><span>Plate number</span><input value={newPlate} onChange={(event) => setNewPlate(event.target.value)} placeholder="AA-3-12345" /></label>
                <label>
                  <span>Vehicle type</span>
                  <select value={newType} onChange={(event) => setNewType(event.target.value as VehicleType)}>
                    <option value="BUS">Bus</option>
                    <option value="MINIBUS">Minibus</option>
                  </select>
                </label>
                <label><span>Seat capacity</span><input type="number" min={1} value={newCapacity} onChange={(event) => setNewCapacity(event.target.value)} /></label>
                <label><span>Mahberat</span><input value={newMahberat} onChange={(event) => setNewMahberat(event.target.value)} /></label>
                <label style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                  <input type="checkbox" checked={driverAgreed} onChange={(event) => setDriverAgreed(event.target.checked)} />
                  <span>The driver agreed to join this terminal&apos;s queue.</span>
                </label>
                <button className="primary-button" onClick={handleAddVehicle} disabled={!driverAgreed}>Add agreed driver to queue</button>
              </div>
            )}

            {/* Assign */}
            {modal.kind === "assign" && (() => {
              const t = trips.find((x) => x.tripId === modal.tripId);
              return (
                <div className="form-fields">
                  <div style={{ background:"#f8f9fa",borderRadius:8,padding:"10px 12px",marginBottom:8 }}>
                    <strong style={{ fontSize:13 }}>{route.name}</strong>
                    <span style={{ display:"block",color:"#6b7280",fontSize:11,marginTop:3 }}>{t ? formatTime(t.launchHour,t.launchMinute) : "—"} {t?.periodLabel}</span>
                  </div>
                  <label>
                    <span>Vehicle from shared queue</span>
                    <select value={assignVehicleId} onChange={(e) => { setAssignVehicleId(e.target.value); const v=routeVehicles.find((x)=>x.vehicleId===e.target.value); setAssignFare(String(v?.type==="BUS"?route.defaultFareBus:route.defaultFareMinibus)); }} style={{ height:44,border:"1px solid #d1d5db",borderRadius:7,padding:"0 10px",width:"100%" }}>
                      <option value="">— choose vehicle —</option>
                      {queuedVehicles.map((v) => <option key={v.vehicleId} value={v.vehicleId}>#{v.queuePosition} · {v.plateNumber} ({v.type==="BUS"?"Bus":"Minibus"}, {v.seatCapacity} seats, {v.mahberat})</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Fare (ETB)</span>
                    <input type="number" value={assignFare} onChange={(e) => setAssignFare(e.target.value)} style={{ height:44,border:"1px solid #d1d5db",borderRadius:7,padding:"0 12px",width:"100%" }} />
                  </label>
                  <button className="primary-button" style={{ marginTop:8 }} onClick={handleAssign} disabled={!assignVehicleId||!assignFare}>Assign vehicle</button>
                </div>
              );
            })()}

            {/* Add trip */}
            {modal.kind === "addTrip" && (
              <div className="form-fields">
                <div style={{ background:"#f0f5ff",borderRadius:8,padding:"10px 12px",marginBottom:8,fontSize:12,color:"#2d4a8a" }}>
                  New departure for {route.name} ({modal.travelDay}). Assign a vehicle after creating.
                </div>
                <label><span>Hour (0–23 EAT)</span><input type="number" min={0} max={23} value={newHour} onChange={(e) => setNewHour(e.target.value)} style={{ height:44,border:"1px solid #d1d5db",borderRadius:7,padding:"0 12px",width:"100%",fontSize:20,fontWeight:700 }} /></label>
                <label><span>Minute (0–59)</span><input type="number" min={0} max={59} value={newMinute} onChange={(e) => setNewMinute(e.target.value)} style={{ height:44,border:"1px solid #d1d5db",borderRadius:7,padding:"0 12px",width:"100%",fontSize:20,fontWeight:700 }} /></label>
                <div style={{ background:"#f8f9fa",borderRadius:8,padding:"8px 12px",fontSize:12,color:"#6b7280" }}>
                  Preview: <strong>{formatTime(parseInt(newHour)||0,parseInt(newMinute)||0)}</strong> {periodFor(parseInt(newHour)||0)}
                </div>
                <button className="primary-button" style={{ marginTop:8 }} onClick={handleAddTrip}>Add departure slot</button>
              </div>
            )}

            {/* Swap */}
            {modal.kind === "swap" && (() => {
              const t = trips.find((x) => x.tripId === modal.tripId);
              const curV = routeVehicles.find((x) => x.vehicleId === t?.vehicleId);
              const occupied = (t?.paidSeats??0) + (t?.lockedSeats??0);
              return (
                <div className="form-fields">
                  <div style={{ background:"#f8f9fa",borderRadius:8,padding:"10px 12px",marginBottom:8 }}>
                    <strong style={{ fontSize:13 }}>{route.destination} · {t ? formatTime(t.launchHour,t.launchMinute) : "—"}</strong>
                    <span style={{ display:"block",color:"#6b7280",fontSize:11,marginTop:3 }}>Current: {curV?.plateNumber} · {occupied} paid/locked seats</span>
                  </div>
                  <label>
                    <span>Replacement vehicle</span>
                    <select value={swapVehicleId} onChange={(e) => setSwapVehicleId(e.target.value)} style={{ height:44,border:"1px solid #d1d5db",borderRadius:7,padding:"0 10px",width:"100%" }}>
                      <option value="">— choose —</option>
                      {queuedVehicles.map((v) => <option key={v.vehicleId} value={v.vehicleId} disabled={v.seatCapacity<occupied}>#{v.queuePosition} · {v.plateNumber} ({v.seatCapacity} seats){v.seatCapacity<occupied?" ⚠ too small":""}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Reason</span>
                    <select value={swapReason} onChange={(e) => setSwapReason(e.target.value)} style={{ height:44,border:"1px solid #d1d5db",borderRadius:7,padding:"0 10px",width:"100%" }}>
                      <option value="BREAKDOWN">Breakdown</option>
                      <option value="OPERATIONAL_SWAP">Operational swap</option>
                    </select>
                  </label>
                  <p style={{ fontSize:11,color:"#6b7280" }}>Capacity guard: replacement must hold ≥ {occupied} seats.</p>
                  <button className="primary-button" onClick={handleSwap} disabled={!swapVehicleId}>Validate &amp; transfer</button>
                </div>
              );
            })()}

            {/* Delay */}
            {modal.kind === "delay" && (() => {
              const t = trips.find((x) => x.tripId === modal.tripId);
              return (
                <div className="form-fields">
                  <div style={{ background:"#fffbeb",borderRadius:8,padding:"10px 12px",marginBottom:8,fontSize:12,color:"#7c5c10" }}>
                    <strong>{route.destination} · {t ? formatTime(t.launchHour,t.launchMinute) : "—"}</strong>
                    <span style={{ display:"block",marginTop:3 }}>SMS will be sent to all paid passengers.</span>
                  </div>
                  <label><span>Delay (minutes)</span><input type="number" min={1} value={delayMin} onChange={(e) => setDelayMin(e.target.value)} style={{ height:44,border:"1px solid #d1d5db",borderRadius:7,padding:"0 12px",width:"100%",fontSize:20,fontWeight:700 }} /></label>
                  <button className="primary-button" onClick={handleDelay}>Set delay &amp; notify</button>
                </div>
              );
            })()}

            {/* Cancel */}
            {modal.kind === "cancel" && (() => {
              const t = trips.find((x) => x.tripId === modal.tripId);
              return (
                <div className="form-fields">
                  <div style={{ background:"#fdeaea",borderRadius:8,padding:"10px 12px",marginBottom:8,color:"#a33e3e",fontSize:12 }}>
                    <strong>⚠ This cancels the trip</strong>
                    <span style={{ display:"block",marginTop:3 }}>{route.destination} · {t ? formatTime(t.launchHour,t.launchMinute) : "—"} · {t?.paidSeats??0} paid passengers will be auto-refunded.</span>
                  </div>
                  <label><span>Mandatory reason</span><input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="e.g. Vehicle breakdown" style={{ height:44,border:"1px solid #d1d5db",borderRadius:7,padding:"0 12px",width:"100%" }} /></label>
                  <button className="primary-button" style={{ background:"#dc2626" }} onClick={handleCancel} disabled={!cancelReason.trim()}>Confirm cancellation</button>
                </div>
              );
            })()}

            {/* Walk-in */}
            {modal.kind === "walkin" && (
              <div className="form-fields">
                <label>
                  <span>Select trip</span>
                  <select value={walkinTripId} onChange={(e) => setWalkinTripId(e.target.value)} style={{ height:44,border:"1px solid #d1d5db",borderRadius:7,padding:"0 10px",width:"100%" }}>
                    <option value="">— choose trip —</option>
                    {routeTrips.filter((t) => t.vehicleId && t.status!=="CANCELLED" && t.status!=="DEPARTED" && t.remainingSeats>0).map((t) => (
                      <option key={t.tripId} value={t.tripId}>{formatTime(t.launchHour,t.launchMinute)} {t.periodLabel} · {t.remainingSeats} seats · {t.fareEtb} ETB ({t.travelDay})</option>
                    ))}
                  </select>
                </label>
                <label><span>Passenger full name</span><input value={walkinName} onChange={(e) => setWalkinName(e.target.value)} placeholder="Full name" style={{ height:44,border:"1px solid #d1d5db",borderRadius:7,padding:"0 12px",width:"100%" }} /></label>
                <label><span>Phone number</span><input value={walkinPhone} onChange={(e) => setWalkinPhone(e.target.value)} placeholder="+251 9…" inputMode="tel" style={{ height:44,border:"1px solid #d1d5db",borderRadius:7,padding:"0 12px",width:"100%" }} /></label>
                <label><span>Number of tickets (max 4)</span><input type="number" min={1} max={4} value={walkinQty} onChange={(e) => setWalkinQty(Math.min(4,Math.max(1,parseInt(e.target.value,10)||1)))} style={{ height:44,border:"1px solid #d1d5db",borderRadius:7,padding:"0 12px",width:"100%",fontWeight:700,fontSize:18 }} /></label>
                {walkinTripId && (
                  <div style={{ background:"#f8f9fa",borderRadius:8,padding:"10px 12px",fontSize:12 }}>
                    <strong>Payment: CASH</strong>
                    <span style={{ display:"block",color:"#6b7280",marginTop:3 }}>Total: {(trips.find((t)=>t.tripId===walkinTripId)?.fareEtb??0)*walkinQty} ETB · Issued by {actorName}</span>
                  </div>
                )}
                <button className="primary-button" onClick={handleWalkin} disabled={!walkinTripId||!walkinName.trim()||!walkinPhone.trim()}>Issue walk-in ticket</button>
              </div>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}
