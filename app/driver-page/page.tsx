"use client";

import { useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatTime, getRoute } from "@/lib/data";
import { useStore } from "@/lib/store";

const DRIVER_SESSION_KEY = "menaheriya-demo-driver";

type DriverSession = {
  username: string;
  vehicleId: string;
  plateNumber: string;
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
      typeof session.vehicleId !== "string" ||
      !session.vehicleId ||
      typeof session.plateNumber !== "string" ||
      !session.plateNumber.trim()
    ) {
      return null;
    }

    return session as DriverSession;
  } catch {
    return null;
  }
}

export default function DriverManifestPage() {
  const router = useRouter();
  const store = useStore();
  const snapshot = useSyncExternalStore(
    subscribeToDriverSession,
    getDriverSessionSnapshot,
    getDriverSessionServerSnapshot
  );
  const session = useMemo(() => parseDriverSession(snapshot), [snapshot]);
  const vehicle = session
    ? store.vehicles.find(
        (entry) =>
          entry.vehicleId === session.vehicleId &&
          entry.plateNumber.toUpperCase() === session.plateNumber.toUpperCase()
      )
    : undefined;
  const assignedTrips = vehicle
    ? store.trips
        .filter(
          (trip) =>
            trip.vehicleId === vehicle.vehicleId &&
            trip.status !== "CANCELLED" &&
            trip.status !== "DEPARTED"
        )
        .sort(
          (a, b) =>
            (a.travelDay === "today" ? 0 : 1) -
              (b.travelDay === "today" ? 0 : 1) ||
            a.launchHour * 60 +
              a.launchMinute -
              (b.launchHour * 60 + b.launchMinute)
        )
    : [];

  if (!session || !vehicle) {
    return (
      <main className="auth-screen">
        <section className="auth-message demo-login-card">
          <h1>Driver sign-in required</h1>
          <p>Sign in before opening a driver manifest.</p>
          <Link className="primary-button" href="/driver">
            Go to driver sign in
          </Link>
        </section>
      </main>
    );
  }

  return (
    <main className="portal">
      <div className="portal-layout">
        <div className="portal-heading">
          <div>
            <p className="eyebrow">Assigned vehicle · {vehicle.plateNumber}</p>
            <h1>My passenger manifest</h1>
          </div>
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

        <p className="panel" style={{ fontSize: 13 }}>
          This page only shows departures assigned to your vehicle.
        </p>

        {assignedTrips.length === 0 ? (
          <section className="panel empty-state">
            <h2>No departures assigned</h2>
            <p>
              Your manifest will appear after an admin assigns this vehicle to
              a departure.
            </p>
          </section>
        ) : (
          <div className="portal-grid">
            {assignedTrips.map((trip) => {
              const route = getRoute(trip.routeId);
              return (
                <section className="panel" key={trip.tripId}>
                  <p className="eyebrow">
                    {trip.travelDay === "today" ? "Today" : "Tomorrow"} ·{" "}
                    {formatTime(trip.launchHour, trip.launchMinute)}
                  </p>
                  <h2>{route?.name ?? "Assigned route"}</h2>
                  <p>
                    {trip.remainingSeats} available of {trip.totalSeats} seats
                  </p>
                  <p className="status-pill">{trip.status}</p>
                  <p className="empty-state">
                    Passenger records are not available in this demo page yet.
                  </p>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
