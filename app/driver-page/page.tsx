"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatTime } from "@/lib/data";

const DRIVER_SESSION_KEY = "menaheriya-demo-driver";

type DriverSession = {
  username: string;
  plateNumber: string;
};

type ManifestPassenger = {
  passengerEntryId: string;
  fullName: string;
  phone: string;
  boarded: boolean;
};

type ManifestBooking = {
  bookingId: string;
  buyerName: string;
  buyerPhone: string;
  ticketQuantity: number;
  totalEtb: number;
  status: string;
  passengers: ManifestPassenger[];
  boardedCount: number;
  allBoarded: boolean;
};

type ManifestTrip = {
  tripId: string;
  routeId: string;
  routeName: string;
  travelDay: "today" | "tomorrow";
  launchHour: number;
  launchMinute: number;
  periodLabel: string;
  fareEtb: number;
  totalSeats: number;
  remainingSeats: number;
  status: string;
  bookings: ManifestBooking[];
};

type Manifest = {
  vehicle: {
    vehicleId: string;
    plateNumber: string;
    type: string;
    seatCapacity: number;
    mahberat: string;
    homeTerminalCode: string | null;
  };
  trips: ManifestTrip[];
};

function subscribeToDriverSession(listener: () => void) {
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}

function getDriverSessionSnapshot() {
  return typeof window === "undefined"
    ? null
    : window.sessionStorage.getItem(DRIVER_SESSION_KEY);
}

function getDriverSessionServerSnapshot() {
  return null;
}

function parseDriverSession(snapshot: string | null): DriverSession | null {
  if (!snapshot) return null;
  try {
    const value: unknown = JSON.parse(snapshot);
    if (!value || typeof value !== "object") return null;

    const session = value as Partial<DriverSession>;
    if (
      typeof session.username !== "string" ||
      !session.username.trim() ||
      typeof session.plateNumber !== "string" ||
      !session.plateNumber.trim()
    ) {
      return null;
    }

    return { username: session.username, plateNumber: session.plateNumber };
  } catch {
    return null;
  }
}

export default function DriverManifestPage() {
  const router = useRouter();
  const snapshot = useSyncExternalStore(
    subscribeToDriverSession,
    getDriverSessionSnapshot,
    getDriverSessionServerSnapshot
  );
  const session = useMemo(() => parseDriverSession(snapshot), [snapshot]);

  // Auto-create a demo session for Clerk-authenticated drivers if none exists
  useEffect(() => {
    if (!snapshot) {
      fetch("/api/auth/me").then((r) => r.json()).then((d) => {
        if (d?.user?.plate_number) {
          sessionStorage.setItem(DRIVER_SESSION_KEY, JSON.stringify({ username: d.user.full_name || "driver", plateNumber: d.user.plate_number }));
          window.dispatchEvent(new Event("storage"));
        }
      }).catch(() => {});
    }
  }, [snapshot]);

  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);

  const loadManifest = useCallback(async (plate: string) => {
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch(
        `/api/driver/manifest?plate=${encodeURIComponent(plate)}`,
        { cache: "no-store" }
      );
      if (response.status === 404) {
        setManifest(null);
        setMessage("No vehicle with that plate number is registered.");
        return;
      }
      if (!response.ok) {
        setManifest(null);
        setMessage("Could not load your manifest. Please try again.");
        return;
      }
      setManifest((await response.json()) as Manifest);
    } catch {
      setManifest(null);
      setMessage("Could not load your manifest. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    // Defer so the effect body does not call setState synchronously.
    const timer = window.setTimeout(() => {
      void loadManifest(session.plateNumber);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [session, loadManifest]);

  const verifyBooking = async (bookingId: string) => {
    if (!session) return;
    setBusyBookingId(bookingId);
    setMessage("");
    try {
      const response = await fetch("/api/driver/board", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          plate: session.plateNumber,
          bookingId,
          actorLabel: session.username,
        }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        setMessage(data?.error ?? "Could not verify this booking. Please try again.");
        return;
      }
      await loadManifest(session.plateNumber);
    } catch {
      setMessage("Could not verify this booking. Please try again.");
    } finally {
      setBusyBookingId(null);
    }
  };

  if (!session) return null;

  const trips = manifest?.trips ?? [];

  return (
    <main className="portal">
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="brand" href="/driver-page" aria-label="Driver manifest">
            <span className="brand-mark"><span /></span>
            <span>
              <strong>Menaheriya</strong>
              <small>{manifest?.vehicle.plateNumber ?? session.plateNumber}</small>
            </span>
          </Link>
          <div className="header-actions">
            <button
              className="logout-button"
              type="button"
              onClick={() => {
                sessionStorage.removeItem(DRIVER_SESSION_KEY);
                router.replace("/driver");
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
            <p className="eyebrow">
              Assigned vehicle · {manifest?.vehicle.plateNumber ?? session.plateNumber}
            </p>
            <h1>My passenger manifest</h1>
          </div>
        </div>

        <p className="panel" style={{ fontSize: 13 }}>
          Every confirmed booking on your departures is listed here with the
          passenger&apos;s name, phone number and booking ID. When a passenger
          arrives, check their booking ID and name, then tap Verify to board them.
        </p>

        {message ? (
          <p role="alert" className="login-error">
            {message}
          </p>
        ) : null}

        {loading && !manifest ? (
          <section className="panel empty-state">
            <h2>Loading your manifest…</h2>
          </section>
        ) : trips.length === 0 ? (
          <section className="panel empty-state">
            <h2>No departures assigned</h2>
            <p>
              Your manifest will appear after an admin assigns this vehicle to a
              departure.
            </p>
          </section>
        ) : (
          <div className="portal-grid" style={{ gridTemplateColumns: "1fr" }}>
            {trips.map((trip) => (
              <section className="panel" key={trip.tripId}>
                <p className="eyebrow">
                  {trip.travelDay === "today" ? "Today" : "Tomorrow"} ·{" "}
                  {formatTime(trip.launchHour, trip.launchMinute)} · {trip.periodLabel}
                </p>
                <h2>{trip.routeName}</h2>
                <p>
                  {trip.remainingSeats} available of {trip.totalSeats} seats ·{" "}
                  {trip.status}
                </p>

                {trip.bookings.length === 0 ? (
                  <p className="empty-state">No confirmed bookings yet.</p>
                ) : (
                  <ul className="manifest-bookings">
                    {trip.bookings.map((booking) => (
                      <li key={booking.bookingId} className="manifest-booking">
                        <div className="manifest-booking-head">
                          <strong>{booking.buyerName}</strong>
                          <span className="status-pill">
                            {booking.boardedCount}/{booking.ticketQuantity} boarded
                          </span>
                        </div>
                        <p className="manifest-booking-ref">
                          Booking ID: {booking.bookingId}
                        </p>
                        <p className="manifest-booking-ref">
                          Phone: {booking.buyerPhone}
                        </p>
                        <p className="manifest-booking-ref">{booking.totalEtb} ETB</p>
                        <ul className="manifest-passengers">
                          {booking.passengers.map((passenger) => (
                            <li key={passenger.passengerEntryId}>
                              {passenger.fullName}
                              {passenger.phone ? ` · ${passenger.phone}` : ""}
                              {passenger.boarded ? " ✓ boarded" : ""}
                            </li>
                          ))}
                        </ul>
                        <button
                          className="manifest-verify"
                          type="button"
                          disabled={booking.allBoarded || busyBookingId === booking.bookingId}
                          onClick={() => verifyBooking(booking.bookingId)}
                        >
                          {booking.allBoarded
                            ? "Verified ✓"
                            : busyBookingId === booking.bookingId
                              ? "Verifying…"
                              : "Verify & board"}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
