"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ALL_ROUTES,
  SEED_TRIPS,
  TERMINAL_NAMES,
  formatTime,
  getRoute,
  getVehicle,
} from "@/lib/data";
import SiteHeader from "@/app/components/site-header";
import { useDemoAdminSession } from "@/app/components/use-demo-admin-session";
import SupportCenter from "@/app/components/support-center";

type Lang = "EN" | "አማ";

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    location: (
      <>
        <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
        <circle cx="12" cy="10" r="2.5" />
      </>
    ),
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M16 3v4M8 3v4M3 10h18" />
      </>
    ),
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </>
    ),
    bus: (
      <>
        <rect x="3" y="4" width="18" height="14" rx="3" />
        <path d="M7 18v3M17 18v3M3 11h18M7 8h.01M17 8h.01" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    shield: (
      <>
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
    qr: (
      <>
        <rect x="3" y="3" width="6" height="6" />
        <rect x="15" y="3" width="6" height="6" />
        <rect x="3" y="15" width="6" height="6" />
        <path d="M15 15h2v2h-2zM19 15h2v2h-2zM15 19h2v2h-2zM19 19h2v2h-2z" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

type BookingStep = "details" | "otp" | "payment" | "certificate";

export default function Home({
  mode = "passenger",
}: {
  mode?: "passenger" | "admin-passenger";
} = {}) {
  const router = useRouter();
  const storedAdminSession = useDemoAdminSession();
  const adminSession = mode === "admin-passenger" ? storedAdminSession : null;

  useEffect(() => {
    if (mode === "admin-passenger" && !storedAdminSession) {
      router.replace("/auth_admin");
    }
  }, [mode, router, storedAdminSession]);
  const [lang, setLang] = useState<Lang>("EN");
  const [travelDay, setTravelDay] = useState<"today" | "tomorrow">("today");
  const [passengerOrigin, setPassengerOrigin] = useState<"BAHIRDAR" | "GONDAR">("BAHIRDAR");
  const [destination, setDestination] = useState("all");
  const [vehicleFilter, setVehicleFilter] = useState("all");
  const [todayLabel, setTodayLabel] = useState("Today");
  const [tomorrowLabel, setTomorrowLabel] = useState("Tomorrow");
  const activeDestination = adminSession?.routeId ?? destination;
  const originTerminalId = adminSession?.originTerminalId ?? passengerOrigin;
  const visibleRoutes = adminSession
    ? ALL_ROUTES.filter((route) => route.routeId === adminSession.routeId)
    : ALL_ROUTES.filter((route) => route.originTerminalId === originTerminalId);
  const activeRoute = visibleRoutes.find(
    (route) => route.routeId === activeDestination
  );
  const originName = TERMINAL_NAMES[originTerminalId];
  const originNameAm =
    originTerminalId === "GONDAR" ? "ጎንደር" : "ባህር ዳር";
  const statusTrips = SEED_TRIPS.filter(
    (trip) =>
      trip.travelDay === "today" &&
      getRoute(trip.routeId)?.originTerminalId === originTerminalId &&
      (!adminSession || trip.routeId === adminSession.routeId)
  );

  // booking flow
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [step, setStep] = useState<BookingStep>("details");
  const [qty, setQty] = useState(1);
  const [names, setNames] = useState<string[]>([""]);
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [seconds, setSeconds] = useState(300);

  // lock countdown
  useEffect(() => {
    if (step !== "payment") return;
    const t = window.setInterval(
      () => setSeconds((s) => Math.max(0, s - 1)),
      1000
    );
    return () => window.clearInterval(t);
  }, [step]);

  useEffect(() => {
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);

  const trips = useMemo(() => {
    return SEED_TRIPS.filter((trip) => {
      if (trip.travelDay !== travelDay) return false;
      if (trip.vehicleId === null) return false; // unassigned = not bookable
      if (trip.status === "DEPARTED" || trip.status === "CANCELLED") return false;
      if (getRoute(trip.routeId)?.originTerminalId !== originTerminalId) return false;
      if (activeDestination !== "all" && trip.routeId !== activeDestination)
        return false;
      if (vehicleFilter !== "all") {
        const v = getVehicle(trip.vehicleId);
        if (!v || v.type !== vehicleFilter) return false;
      }
      return true;
    });
  }, [travelDay, activeDestination, vehicleFilter, originTerminalId]);

  const selectedTrip = SEED_TRIPS.find((t) => t.tripId === selectedTripId) ?? null;
  const selectedRoute = selectedTrip ? getRoute(selectedTrip.routeId) : null;
  const selectedVehicle = selectedTrip ? getVehicle(selectedTrip.vehicleId) : null;

  const openBooking = (tripId: string) => {
    setSelectedTripId(tripId);
    setStep("details");
    setQty(1);
    setNames([""]);
    setPhone("");
    setOtp("");
  };

  const closeBooking = () => setSelectedTripId(null);

  const changeQty = (n: number) => {
    const bounded = Math.max(1, Math.min(4, n));
    setQty(bounded);
    setNames((prev) => {
      const next = prev.slice(0, bounded);
      while (next.length < bounded) next.push("");
      return next;
    });
  };

  const startPayment = () => {
    if (!selectedTrip) return;
    const lockSec = selectedTrip.remainingSeats <= 3 ? 180 : 300;
    setSeconds(lockSec);
    setStep("payment");
  };

  const countdownLabel = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  // today's real date label — computed client-side only (not during prerender)
  useEffect(() => {
    const fmt = (d: Date) =>
      d.toLocaleDateString("en-ET", { weekday: "short", month: "short", day: "numeric" });
    setTodayLabel(fmt(new Date()));
    setTomorrowLabel(fmt(new Date(Date.now() + 86400000)));
  }, []);

  if (mode === "admin-passenger" && !storedAdminSession) {
    return (
      <main className="auth-screen">
        <p role="status">Checking staff session...</p>
      </main>
    );
  }

  return (
    <main>
      <SiteHeader
        subtitle={`${originName} Terminal`}
        onBrandClick={closeBooking}
        showNavigation={mode === "admin-passenger"}
        brandHref={mode === "admin-passenger" ? "/admin" : "/"}
        actions={
          <>
            {mode === "passenger" ? (
              <SupportCenter mode="PASSENGER" terminalId={originTerminalId} />
            ) : null}
            <div className="language-switch" aria-label="Language">
              <button
                className={lang === "EN" ? "active" : ""}
                onClick={() => setLang("EN")}
              >
                EN
              </button>
              <button
                className={lang === "አማ" ? "active" : ""}
                onClick={() => setLang("አማ")}
              >
                አማ
              </button>
            </div>
          </>
        }
      />

      <section className="hero">
        <div className="hero-inner">
          <div className="hero-copy">
            <p className="eyebrow">
              {lang === "EN"
                ? `${originName} regional terminal`
                : `${originNameAm} ዋና ተርሚናል`}
            </p>
            <h1>
              {lang === "EN"
                ? "Where are you travelling?"
                : "የት ነዉ የሚጓዙት?"}
            </h1>
          </div>
          <div className="search-card">
            {/* origin — fixed */}
            <label>
              <span>{lang === "EN" ? "From" : "መነሻ"}</span>
              <div className="input-wrap">
                <Icon name="location" size={18} />
                <select
                  value={originTerminalId}
                  onChange={(e) => {
                    if (adminSession) return;
                    setPassengerOrigin(e.target.value as "BAHIRDAR" | "GONDAR");
                    setDestination("all");
                    setVehicleFilter("all");
                  }}
                  disabled={Boolean(adminSession)}
                >
                  {adminSession ? (
                    <option value={originTerminalId}>{originName}</option>
                  ) : (
                    <>
                      <option value="BAHIRDAR">
                        {lang === "EN" ? "Bahirdar" : "ባህር ዳር"}
                      </option>
                      <option value="GONDAR">
                        {lang === "EN" ? "Gondar (Gonder)" : "ጎንደር"}
                      </option>
                    </>
                  )}
                </select>
              </div>
            </label>

            {/* destination */}
            <label>
              <span>{lang === "EN" ? "To" : "መድረሻ"}</span>
              <div className="input-wrap">
                <Icon name="location" size={18} />
                <select
                  value={activeDestination}
                  onChange={(e) => setDestination(e.target.value)}
                >
                  {!adminSession && (
                    <option value="all">
                      {lang === "EN" ? "All destinations" : "ሁሉም መድረሻዎች"}
                    </option>
                  )}
                  {visibleRoutes.map((r) => (
                    <option key={r.routeId} value={r.routeId}>
                      {lang === "EN" ? r.destination : r.destinationAm}
                    </option>
                  ))}
                </select>
              </div>
            </label>

            {/* travel day — TODAY or TOMORROW only */}
            <label>
              <span>{lang === "EN" ? "Travel date" : "የጉዞ ቀን"}</span>
              <div className="input-wrap">
                <Icon name="calendar" size={18} />
                <select
                  value={travelDay}
                  onChange={(e) =>
                    setTravelDay(e.target.value as "today" | "tomorrow")
                  }
                >
                  <option value="today">
                    {lang === "EN"
                      ? `Today — ${todayLabel}`
                      : `ዛሬ — ${todayLabel}`}
                  </option>
                  <option value="tomorrow">
                    {lang === "EN"
                      ? `Tomorrow — ${tomorrowLabel}`
                      : `ነገ — ${tomorrowLabel}`}
                  </option>
                </select>
              </div>
            </label>

            <button className="search-button" aria-label="Search trips">
              <Icon name="search" />
              <span>{lang === "EN" ? "Search" : "ፈልግ"}</span>
            </button>
          </div>
        </div>
      </section>

      <section className="content">
        <div className="main-column">
          <div className="section-heading">
            <div>
              <p className="eyebrow dark">
                {travelDay === "today"
                  ? lang === "EN"
                    ? "Today's departures"
                    : "የዛሬ ጉዞዎች"
                  : lang === "EN"
                  ? "Tomorrow's departures"
                  : "የነገ ጉዞዎች"}
              </p>
              <h2>
                {activeDestination === "all"
                  ? lang === "EN"
                    ? `All routes from ${originName}`
                    : `ሁሉም መስመሮች ከ${originNameAm}`
                  : lang === "EN"
                  ? activeRoute?.name
                  : activeRoute
                  ? `${originNameAm} → ${activeRoute.destinationAm}`
                  : ""}
              </h2>
            </div>
            <label className="filter-wrap">
              <span>{lang === "EN" ? "Vehicle" : "ተሸከርካሪ"}</span>
              <select
                value={vehicleFilter}
                onChange={(e) => setVehicleFilter(e.target.value)}
              >
                <option value="all">
                  {lang === "EN" ? "All types" : "ሁሉም"}
                </option>
                <option value="BUS">
                  {lang === "EN" ? "Regional Bus" : "አውቶብስ"}
                </option>
                <option value="MINIBUS">
                  {lang === "EN" ? "Minibus" : "ሚኒባስ"}
                </option>
              </select>
            </label>
          </div>

          {trips.length === 0 ? (
            <div className="empty-state">
              <p>
                {lang === "EN"
                  ? "No departures found for the selected filters."
                  : "ምንም ጉዞ አልተገኘም።"}
              </p>
            </div>
          ) : (
            <div className="trip-list">
              {trips.map((trip) => {
                const route = getRoute(trip.routeId)!;
                const vehicle = getVehicle(trip.vehicleId)!;
                const isFull = trip.status === "FULL" || trip.remainingSeats === 0;
                const isScarce = trip.remainingSeats > 0 && trip.remainingSeats <= 3;
                return (
                  <article className="trip-card" key={trip.tripId}>
                    <div className="trip-time">
                      <strong>{formatTime(trip.launchHour, trip.launchMinute)}</strong>
                      <span>{trip.periodLabel}</span>
                      {trip.status === "DELAYED" && (
                        <span className="status-pill amber" style={{ marginTop: 4, fontSize: 9 }}>
                          +{trip.delayMinutes}min
                        </span>
                      )}
                    </div>
                    <div className="trip-route">
                      <span className="route-dot" />
                      <div>
                        <h3>
                          {lang === "EN" ? route.destination : route.destinationAm}
                        </h3>
                        <p>{lang === "EN" ? route.destinationAm : route.destination}</p>
                      </div>
                    </div>
                    <div className="vehicle-info">
                      <span className="vehicle-icon">
                        <Icon name="bus" />
                      </span>
                      <div>
                        <strong>
                          {lang === "EN"
                            ? vehicle.type === "BUS"
                              ? "Regional Bus"
                              : "Minibus"
                            : vehicle.type === "BUS"
                            ? "አውቶብስ"
                            : "ሚኒባስ"}
                        </strong>
                        <span>{vehicle.plateNumber}</span>
                      </div>
                    </div>
                    <div className="seat-info">
                      {isFull ? (
                        <>
                          <strong className="scarce">ሙሉ / FULL</strong>
                          <span>
                            {lang === "EN"
                              ? "Seats may reopen shortly"
                              : "ቦታ ሊለቀቅ ይችላል"}
                          </span>
                        </>
                      ) : (
                        <>
                          <strong className={isScarce ? "scarce" : ""}>
                            {trip.remainingSeats}{" "}
                            {lang === "EN" ? "seats" : "ቦታዎች"}
                          </strong>
                          <span>
                            {isScarce
                              ? lang === "EN"
                                ? "Almost full"
                                : "ሙሉ ሊሆን ቀርቧል"
                              : lang === "EN"
                              ? "Available"
                              : "ይገኛል"}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="fare-info">
                      <strong>
                        {trip.fareEtb} <small>ETB</small>
                      </strong>
                      <span>
                        {lang === "EN" ? "per passenger" : "በአንድ ሰው"}
                      </span>
                    </div>
                    <button
                      className="book-button"
                      disabled={isFull}
                      onClick={() => !isFull && openBooking(trip.tripId)}
                    >
                      {isFull
                        ? lang === "EN"
                          ? "Full"
                          : "ሙሉ"
                        : lang === "EN"
                        ? "Select"
                        : "ምረጥ"}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <aside className="side-column">
          <div className="status-card">
            <div className="status-head">
              <span>
                <i /> {lang === "EN" ? "Terminal open" : "ተርሚናል ክፍት"}
              </span>
              <strong>ማታ</strong>
            </div>
            <p>
              {lang === "EN"
                ? "Booking window opens 18:00 EAT"
                : "ቦታ ማስያዝ 18:00 ምሽት ይጀምራል"}
            </p>
            <div className="status-grid">
              <div>
                <strong>{statusTrips.filter((trip) => trip.vehicleId).length}</strong>
                <span>{lang === "EN" ? "Departures today" : "የዛሬ ጉዞዎች"}</span>
              </div>
              <div>
                <strong>
                  {statusTrips.filter((trip) => trip.status === "FULL").length}
                </strong>
                <span>{lang === "EN" ? "Full trips" : "ሙሉ ጉዞዎች"}</span>
              </div>
            </div>
          </div>

          <div className="help-card">
            <h3>
              {lang === "EN" ? "Before you travel" : "ከመጓዝዎ በፊት"}
            </h3>
            <div className="help-item">
              <span>
                <Icon name="shield" />
              </span>
              <div>
                <strong>
                  {lang === "EN" ? "Verify your phone" : "ስልክዎን ያረጋግጡ"}
                </strong>
                <p>
                  {lang === "EN"
                    ? "OTP protects your booking"
                    : "OTP ቦታዎን ይጠብቃል"}
                </p>
              </div>
            </div>
            <div className="help-item">
              <span>
                <Icon name="qr" />
              </span>
              <div>
                <strong>
                  {lang === "EN"
                    ? "Keep your certificate"
                    : "ሰርተፊኬትዎን ያስቀምጡ"}
                </strong>
                <p>
                  {lang === "EN"
                    ? "One QR covers all passengers"
                    : "አንድ QR ሁሉንም ሰዎች ይሸፍናል"}
                </p>
              </div>
            </div>
            <div className="help-item">
              <span>
                <Icon name="clock" />
              </span>
              <div>
                <strong>
                  {lang === "EN" ? "Arrive on time" : "ወቅቱን ጠብቀው ይምጡ"}
                </strong>
                <p>
                  {lang === "EN"
                    ? "Be at the terminal before launch"
                    : "ከጉዞ በፊት ተርሚናል ይድረሱ"}
                </p>
              </div>
            </div>
          </div>

          {/* Route quick-glance */}
          <div className="help-card" style={{ marginTop: 12 }}>
            <h3>
              {adminSession
                ? lang === "EN"
                  ? "My route"
                  : "የእኔ መስመር"
                : lang === "EN"
                ? `Routes from ${originName}`
                : originTerminalId === "GONDAR"
                ? "ከጎንደር መስመሮች"
                : "ከባህር ዳር መስመሮች"}
            </h3>
            {visibleRoutes.map((r) => (
              <div
                key={r.routeId}
                className="help-item"
                style={{ cursor: "pointer" }}
                onClick={() => setDestination(r.routeId)}
              >
                <span style={{ width: 34, height: 34, flexShrink: 0, borderRadius: "50%", background: "#f1f4fa", display: "grid", placeItems: "center", color: "#63718a" }}>
                  <Icon name="bus" size={16} />
                </span>
                <div>
                  <strong style={{ fontSize: 12 }}>
                    {lang === "EN" ? r.destination : r.destinationAm}
                  </strong>
                  <p style={{ margin: "3px 0 0", color: "#969dab", fontSize: 10 }}>
                    {r.distanceKm} km ·{" "}
                    {lang === "EN"
                      ? `from ${r.defaultFareBus} ETB`
                      : `ከ ${r.defaultFareBus} ብር`}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </aside>
      </section>

      {/* ── Booking overlay ───────────────────────────────────────────── */}
      {selectedTrip && selectedRoute && selectedVehicle && (
        <div
          className="booking-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Ticket booking"
        >
          <button
            className="overlay-backdrop"
            onClick={closeBooking}
            aria-label="Close booking"
          />
          <aside className="booking-panel">
            {step === "certificate" ? (
              <div className="certificate-view">
                <button
                  className="close-button"
                  onClick={closeBooking}
                  aria-label="Close"
                >
                  ×
                </button>
                <div className="success-mark">✓</div>
                <p className="eyebrow dark">
                  {lang === "EN" ? "Payment confirmed" : "ክፍያ ተረጋግጧል"}
                </p>
                <h2>
                  {lang === "EN" ? "Boarding certificate" : "የሚሳፈሩበት ሰርተፊኬት"}
                </h2>
                <div className="ticket">
                  <div className="ticket-top">
                    <strong>MEN-BDR-{String(Math.floor(Math.random() * 9000) + 1000)}</strong>
                    <span>PAID</span>
                  </div>
                  <div className="qr-placeholder">
                    <Icon name="qr" size={92} />
                  </div>
                  <p className="admit">
                    ADMITS: {qty} PASSENGER{qty > 1 ? "S" : ""}
                  </p>
                  <div className="ticket-route">
                    <strong>{TERMINAL_NAMES[selectedRoute.originTerminalId]}</strong>
                    <span>→</span>
                    <strong>{selectedRoute.destination}</strong>
                  </div>
                  <div className="ticket-meta">
                    <span>{selectedVehicle.plateNumber}</span>
                    <span>
                      {formatTime(selectedTrip.launchHour, selectedTrip.launchMinute)}{" "}
                      {selectedTrip.periodLabel}
                    </span>
                  </div>
                </div>
                <button className="primary-button" onClick={closeBooking}>
                  {lang === "EN" ? "Done" : "ጨርስ"}
                </button>
              </div>
            ) : (
              <>
                <div className="panel-head">
                  <div>
                    <p className="eyebrow dark">
                      {lang === "EN" ? "New booking" : "አዲስ ቦታ ማስያዝ"}
                    </p>
                    <h2>
                      {selectedRoute.name}
                    </h2>
                  </div>
                  <button
                    className="close-button"
                    onClick={closeBooking}
                    aria-label="Close"
                  >
                    ×
                  </button>
                </div>

                {/* ── Step: details ─────────────────────────────────── */}
                {step === "details" && (
                  <>
                    <div className="booking-summary">
                      <span>
                        {selectedVehicle.type === "BUS"
                          ? "Regional Bus"
                          : "Minibus"}{" "}
                        · {selectedVehicle.plateNumber}
                      </span>
                      <strong>
                        {formatTime(selectedTrip.launchHour, selectedTrip.launchMinute)}{" "}
                        {selectedTrip.periodLabel}
                      </strong>
                    </div>
                    <div className="quantity-row">
                      <div>
                        <strong>
                          {lang === "EN" ? "Passengers" : "ተሳፋሪዎች"}
                        </strong>
                        <span>
                          {lang === "EN"
                            ? "Maximum 4 per phone"
                            : "ከአንድ ስልክ ቢበዛ 4"}
                        </span>
                      </div>
                      <div className="stepper">
                        <button onClick={() => changeQty(qty - 1)}>−</button>
                        <strong>{qty}</strong>
                        <button onClick={() => changeQty(qty + 1)}>+</button>
                      </div>
                    </div>
                    <div className="form-fields">
                      {names.map((name, i) => (
                        <label key={i}>
                          <span>
                            {i === 0
                              ? lang === "EN"
                                ? "Primary passenger"
                                : "ዋናው ተሳፋሪ"
                              : `${lang === "EN" ? "Passenger" : "ተሳፋሪ"} ${i + 1}`}
                          </span>
                          <input
                            value={name}
                            onChange={(e) =>
                              setNames((prev) =>
                                prev.map((v, idx) => (idx === i ? e.target.value : v))
                              )
                            }
                            placeholder={
                              lang === "EN" ? "Full name" : "ሙሉ ስም"
                            }
                          />
                        </label>
                      ))}
                      <label>
                        <span>
                          {lang === "EN" ? "Phone number" : "ስልክ ቁጥር"}
                        </span>
                        <input
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+251 9…"
                          inputMode="tel"
                        />
                      </label>
                    </div>
                    <div className="total-row">
                      <span>{lang === "EN" ? "Total" : "ጠቅላላ"}</span>
                      <strong>{selectedTrip.fareEtb * qty} ETB</strong>
                    </div>
                    <button
                      className="primary-button"
                      onClick={() => setStep("otp")}
                    >
                      {lang === "EN" ? "Verify phone via OTP" : "OTP ያረጋግጡ"}
                    </button>
                  </>
                )}

                {/* ── Step: OTP ─────────────────────────────────────── */}
                {step === "otp" && (
                  <div className="payment-view">
                    <div className="timer-card" style={{ background: "#edf3fd", borderColor: "#bdd1ee", color: "#1a3d6e" }}>
                      <Icon name="shield" />
                      <div>
                        <span>
                          {lang === "EN"
                            ? "SMS sent to"
                            : "SMS ተልኳል ወደ"}
                        </span>
                        <strong style={{ fontSize: 16 }}>{phone || "+251 9…"}</strong>
                      </div>
                    </div>
                    <div className="form-fields" style={{ marginTop: 20 }}>
                      <label>
                        <span>
                          {lang === "EN"
                            ? "Enter 6-digit OTP"
                            : "6-ዲጂት OTP ያስገቡ"}
                        </span>
                        <input
                          value={otp}
                          onChange={(e) => setOtp(e.target.value)}
                          placeholder="_ _ _ _ _ _"
                          inputMode="numeric"
                          maxLength={6}
                          style={{ letterSpacing: 8, textAlign: "center", fontSize: 22 }}
                        />
                      </label>
                    </div>
                    <button
                      className="primary-button"
                      style={{ marginTop: 20 }}
                      onClick={startPayment}
                      disabled={otp.length !== 6}
                    >
                      {lang === "EN" ? "Confirm & continue" : "አረጋግጥ"}
                    </button>
                    <button
                      className="text-button"
                      onClick={() => setStep("details")}
                    >
                      {lang === "EN" ? "← Back" : "← ተመለስ"}
                    </button>
                  </div>
                )}

                {/* ── Step: payment ────────────────────────────────── */}
                {step === "payment" && (
                  <div className="payment-view">
                    <div className="timer-card">
                      <Icon name="clock" />
                      <div>
                        <span>
                          {lang === "EN"
                            ? "Seat hold expires in"
                            : "ቦታ ማቆያ ጊዜ"}
                        </span>
                        <strong>{countdownLabel}</strong>
                      </div>
                    </div>
                    <div className="payment-info">
                      <span>{lang === "EN" ? "Amount due" : "የሚከፈለው"}</span>
                      <strong>{selectedTrip.fareEtb * qty} ETB</strong>
                    </div>
                    <div className="payment-method">
                      <span className="payo-mark">Payo</span>
                      <div>
                        <strong>CBE Mobile Banking</strong>
                        <small>Commercial Bank of Ethiopia</small>
                      </div>
                      <span className="check">✓</span>
                    </div>
                    <button
                      className="primary-button"
                      disabled={seconds === 0}
                      onClick={() => setStep("certificate")}
                    >
                      {seconds === 0
                        ? lang === "EN"
                          ? "Hold expired"
                          : "ጊዜ አልፏል"
                        : lang === "EN"
                        ? "Confirm payment"
                        : "ክፍያ አረጋግጥ"}
                    </button>
                    <button
                      className="text-button"
                      onClick={() => setStep("details")}
                    >
                      {lang === "EN"
                        ? "Cancel and release seats"
                        : "ሰርዝ"}
                    </button>
                  </div>
                )}
              </>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}
