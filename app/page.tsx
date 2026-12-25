"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { formatTime, type TripSchedule, type VehicleType } from "@/lib/data";
import { getEthiopiaTravelDate } from "@/lib/service-day";
import {
  catalogOriginTerminals,
  catalogTerminalName,
  catalogTerminalNameAm,
  useRouteCatalog,
} from "@/lib/route-catalog";
import SiteHeader from "@/app/components/site-header";
import { useDemoAdminSession } from "@/app/components/use-demo-admin-session";
import SupportCenter from "@/app/components/support-center";

type Lang = "EN" | "አማ";

type TripLoadState = {
  key: string;
  trips: PassengerTripSchedule[];
  error: string | null;
};

type PassengerTripSchedule = TripSchedule & {
  vehicle: {
    type: VehicleType;
    plateNumber: string;
    seatCapacity: number;
    mahberat: string;
  };
};

function isTripSchedule(value: unknown): value is PassengerTripSchedule {
  if (!value || typeof value !== "object") return false;
  const trip = value as Partial<TripSchedule>;
  const vehicle = "vehicle" in value ? value.vehicle : null;
  return (
    typeof trip.tripId === "string" &&
    typeof trip.routeId === "string" &&
    (typeof trip.vehicleId === "string" || trip.vehicleId === null) &&
    (trip.travelDay === "today" || trip.travelDay === "tomorrow") &&
    typeof trip.launchHour === "number" &&
    typeof trip.launchMinute === "number" &&
    typeof trip.periodLabel === "string" &&
    typeof trip.fareEtb === "number" &&
    typeof trip.totalSeats === "number" &&
    typeof trip.remainingSeats === "number" &&
    typeof vehicle === "object" &&
    vehicle !== null &&
    "type" in vehicle &&
    (vehicle.type === "BUS" || vehicle.type === "MINIBUS") &&
    "plateNumber" in vehicle &&
    typeof vehicle.plateNumber === "string" &&
    "seatCapacity" in vehicle &&
    typeof vehicle.seatCapacity === "number" &&
    "mahberat" in vehicle &&
    typeof vehicle.mahberat === "string" &&
    ["SCHEDULED", "OPEN", "FULL", "DELAYED", "DEPARTED", "CANCELLED"].includes(
      trip.status ?? ""
    )
  );
}

type PendingBookingRecord = {
  requestKey: string;
  bookingId: string;
  tripId: string;
  phone: string;
  quantity: number;
  names: string[];
  totalEtb: number;
  routeName: string;
  departureLabel: string;
  lockExpiresAt?: string;
};

const PENDING_BOOKING_STORAGE_KEY = "menaheriya.pending-booking";

function isPendingBookingRecord(value: unknown): value is PendingBookingRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<PendingBookingRecord>;
  return (
    typeof record.requestKey === "string" &&
    record.requestKey.length > 0 &&
    typeof record.bookingId === "string" &&
    record.bookingId.length > 0 &&
    typeof record.tripId === "string" &&
    record.tripId.length > 0 &&
    typeof record.phone === "string" &&
    typeof record.quantity === "number" &&
    record.quantity >= 1 &&
    record.quantity <= 4 &&
    Array.isArray(record.names) &&
    record.names.length === record.quantity &&
    record.names.every((name) => typeof name === "string") &&
    typeof record.totalEtb === "number" &&
    Number.isFinite(record.totalEtb) &&
    typeof record.routeName === "string" &&
    typeof record.departureLabel === "string"
  );
}

function readPendingBooking(): PendingBookingRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PENDING_BOOKING_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isPendingBookingRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writePendingBooking(record: PendingBookingRecord) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PENDING_BOOKING_STORAGE_KEY, JSON.stringify(record));
  } catch {
    return;
  }
}

function clearPendingBooking() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PENDING_BOOKING_STORAGE_KEY);
  } catch {
    return;
  }
}

function isPendingCheckoutStale(
  pending: PendingBookingRecord | null,
  now = Date.now()
): boolean {
  if (!pending) return false;
  if (!pending.lockExpiresAt) return true;
  const expires = Date.parse(pending.lockExpiresAt);
  if (!Number.isFinite(expires)) return true;
  return now >= expires;
}

function verifyReasonMessage(reason?: string): string {
  switch (reason) {
    case "LATE_PAYMENT":
      return "This payment was made outside the allowed time window. Please start a new booking.";
    case "TRIP_CANCELLED":
      return "This trip was cancelled, so the seats were released.";
    case "FARE_DIFFERENCE":
      return "The amount paid does not match the fare. Please contact support.";
    default:
      return "Payment could not be confirmed. Check your reference number and try again.";
  }
}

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

const emptySubscribe = () => () => {};
const getHydratedClientSnapshot = () => true;
const getHydratedServerSnapshot = () => false;
const formatDayLabel = (date: Date) =>
  date.toLocaleDateString("en-ET", {
    timeZone: "Africa/Addis_Ababa",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
const getTodayLabel = () => formatDayLabel(getEthiopiaTravelDate("today"));
const getTomorrowLabel = () => formatDayLabel(getEthiopiaTravelDate("tomorrow"));

export default function Home({
  mode = "passenger",
}: {
  mode?: "passenger" | "admin-passenger";
} = {}) {
  const router = useRouter();
  const hydrated = useSyncExternalStore(
    emptySubscribe,
    getHydratedClientSnapshot,
    getHydratedServerSnapshot
  );
  const storedAdminSession = useDemoAdminSession();
  const adminSession = mode === "admin-passenger" ? storedAdminSession : null;
  const catalog = useRouteCatalog();
  const routeById = useMemo(
    () => new Map(catalog.routes.map((route) => [route.routeId, route])),
    [catalog.routes]
  );
  const originTerminals = catalogOriginTerminals();

  useEffect(() => {
    // Wait for hydration so the browser session has been read before deciding
    // the staff session is missing (the server snapshot is always null).
    if (!hydrated) return;
    if (mode === "admin-passenger" && !storedAdminSession) {
      router.replace("/sign-in");
    }
  }, [hydrated, mode, router, storedAdminSession]);
  const [lang, setLang] = useState<Lang>("EN");
  const [travelDay, setTravelDay] = useState<"today" | "tomorrow">("today");
  const [passengerOrigin, setPassengerOrigin] = useState("BAHIRDAR");
  const [destination, setDestination] = useState("all");
  const [vehicleFilter, setVehicleFilter] = useState("all");
  const todayLabel = useSyncExternalStore(emptySubscribe, getTodayLabel, () => "Today");
  const tomorrowLabel = useSyncExternalStore(emptySubscribe, getTomorrowLabel, () => "Tomorrow");
  const activeDestination = adminSession?.routeId ?? destination;
  const originTerminalId =
    adminSession?.originTerminalId ??
    (originTerminals.some((terminal) => terminal.code === passengerOrigin)
      ? passengerOrigin
      : originTerminals[0]?.code ?? passengerOrigin);
  const visibleRoutes = adminSession
    ? catalog.routes.filter((route) => route.routeId === adminSession.routeId)
    : catalog.routes.filter((route) => route.originTerminalId === originTerminalId);
  const activeRoute = visibleRoutes.find(
    (route) => route.routeId === activeDestination
  );
  const originName = catalogTerminalName(originTerminalId);
  const originNameAm = catalogTerminalNameAm(originTerminalId);
  // booking flow
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [names, setNames] = useState<string[]>([""]);
  const [phone, setPhone] = useState("");
  const [bookingError, setBookingError] = useState("");
  const [pendingBooking, setPendingBooking] = useState<PendingBookingRecord | null>(null);
  const [isSubmittingBooking, setIsSubmittingBooking] = useState(false);
  const [paymentStep, setPaymentStep] = useState<"idle" | "verifying" | "verified" | "success">("idle");
  const [verifyError, setVerifyError] = useState("");
  const [paymentResult, setPaymentResult] = useState<{
    bookingId: string;
    amount: number | null;
    payerName: string | null;
  } | null>(null);
  const [transactionRef, setTransactionRef] = useState("");
  const [selectedBank, setSelectedBank] = useState<"telebirr" | "cbe">("telebirr");
  const [tripLoad, setTripLoad] = useState<TripLoadState | null>(null);
  const scheduleKey = `${originTerminalId}:${travelDay}`;

  useEffect(() => {
    const controller = new AbortController();
    const loadTrips = async () => {
      try {
        const response = await fetch(
          `/api/trips?day=${travelDay}&origin=${encodeURIComponent(originTerminalId)}`,
          { signal: controller.signal, cache: "no-store" }
        );
        let body: unknown;
        try {
          body = await response.json();
        } catch {
          throw new Error("The departures service returned an invalid response.");
        }
        if (!response.ok) {
          const message =
            typeof body === "object" &&
            body !== null &&
            "error" in body &&
            typeof body.error === "string"
              ? body.error
              : "Could not load departures.";
          throw new Error(message);
        }
        if (
          typeof body !== "object" ||
          body === null ||
          !("trips" in body) ||
          !Array.isArray(body.trips) ||
          !body.trips.every(isTripSchedule)
        ) {
          throw new Error("The departures service returned invalid trip data.");
        }
        setTripLoad({ key: scheduleKey, trips: body.trips, error: null });
      } catch (error) {
        if (controller.signal.aborted) return;
        setTripLoad({
          key: scheduleKey,
          trips: [],
          error: error instanceof Error ? error.message : "Could not load departures.",
        });
      }
    };

    void loadTrips();
    return () => controller.abort();
  }, [originTerminalId, scheduleKey, travelDay]);

  useEffect(() => {
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);

  const scheduleTrips =
    tripLoad?.key === scheduleKey ? tripLoad.trips : [];
  const scheduleError =
    tripLoad?.key === scheduleKey ? tripLoad.error : null;
  const scheduleLoaded = tripLoad?.key === scheduleKey;
  const trips = useMemo(
    () =>
      scheduleTrips.filter((trip) => {
        // Skip departures whose route is not in the catalog yet. This covers the
        // moment a newly added route's trips arrive before /api/routes resolves.
        if (!routeById.has(trip.routeId)) return false;
        if (activeDestination !== "all" && trip.routeId !== activeDestination) {
          return false;
        }
        if (vehicleFilter !== "all") {
          if (trip.vehicle.type !== vehicleFilter) return false;
        }
        return true;
      }),
    [scheduleTrips, activeDestination, vehicleFilter, routeById]
  );
  const statusTrips = scheduleTrips.filter(
    (trip) =>
      routeById.get(trip.routeId)?.originTerminalId === originTerminalId &&
      (!adminSession || trip.routeId === adminSession.routeId)
  );
  const selectedTrip =
    scheduleTrips.find((trip) => trip.tripId === selectedTripId) ?? null;
  const selectedRoute = selectedTrip
    ? routeById.get(selectedTrip.routeId) ?? null
    : null;
  const selectedVehicle = selectedTrip?.vehicle ?? null;
  const pendingStale = pendingBooking ? isPendingCheckoutStale(pendingBooking) : false;

  const applyPendingBooking = (pending: PendingBookingRecord) => {
    setSelectedTripId(pending.tripId);
    setQty(pending.quantity);
    setNames([...pending.names]);
    setPhone(pending.phone);
    setBookingError("");
    setIsSubmittingBooking(false);
    setPendingBooking(pending);
    setVerifyError("");
    setPaymentResult(null);
    setTransactionRef("");
    setPaymentStep("verified");
  };

  const startFreshBooking = (pending: PendingBookingRecord) => {
    clearPendingBooking();
    setPendingBooking(null);
    setSelectedTripId(pending.tripId);
    setQty(pending.quantity);
    setNames([...pending.names]);
    setPhone(pending.phone);
    setBookingError(
      lang === "EN"
        ? "Your previous payment link expired. You can update your details and pay again."
        : "የቀድሞው የክፍያ ጊዜ አልፏል። መረጃዎን አዘምነው በድጋሚ መክፈል ይችላሉ።"
    );
    setIsSubmittingBooking(false);
    setVerifyError("");
    setPaymentResult(null);
    setTransactionRef("");
    setPaymentStep("idle");
  };

  const openBooking = (tripId: string) => {
    const pending = readPendingBooking();
    if (pending && pending.tripId === tripId) {
      applyPendingBooking(pending);
      return;
    }
    if (pending) setPendingBooking(pending);
    setSelectedTripId(tripId);
    setQty(1);
    setNames([""]);
    setPhone("");
    setBookingError("");
    setIsSubmittingBooking(false);
    setVerifyError("");
    setPaymentResult(null);
    setTransactionRef("");
    setPaymentStep("idle");
  };

  const closeBooking = () => setSelectedTripId(null);

  const continueToPayment = async () => {
    if (isSubmittingBooking) return;
    if (!selectedTrip) {
      setBookingError(lang === "EN" ? "Select a trip first." : "መጀመሪያ ጉዞ ይምረጡ።");
      return;
    }
    if (names.some((name) => !name.trim())) {
      setBookingError(lang === "EN" ? "Enter every passenger's full name." : "የእያንዳንዱን ተሳፋሪ ሙሉ ስም ያስገቡ።");
      return;
    }
    if (!phone.trim()) {
      setBookingError(lang === "EN" ? "Enter a phone number." : "ስልክ ቁጥር ያስገቡ።");
      return;
    }

    const trimmedNames = names.map((name) => name.trim());
    const pending = readPendingBooking();
    const currentTotal = selectedTrip.fareEtb * qty;
    const detailsMatch =
      pending !== null &&
      pending.tripId === selectedTripId &&
      pending.phone === phone.trim() &&
      pending.quantity === qty &&
      pending.names.length === trimmedNames.length &&
      pending.names.every((name, index) => name.trim() === trimmedNames[index]) &&
      Math.abs(pending.totalEtb - currentTotal) < 0.01;

    const key = detailsMatch && pending ? pending.requestKey : crypto.randomUUID();
    if (!detailsMatch) {
      clearPendingBooking();
      setPendingBooking(null);
    }
    setBookingError("");
    setVerifyError("");
    setIsSubmittingBooking(true);
    setPaymentStep("idle");

    try {
      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tripId: selectedTrip.tripId,
          requestKey: key,
          passengerNames: trimmedNames,
          phone: phone.trim(),
        }),
      });
      let result: unknown;
      try {
        result = await response.json();
      } catch {
        throw new Error("The booking service returned an invalid response.");
      }
      if (!response.ok) {
        const record = result as { error?: string; status?: string } | null;
        if (response.status === 409 && record?.status === "PAID") {
          clearPendingBooking();
          setPendingBooking(null);
          setBookingError(lang === "EN" ? "This booking is already paid. Use the booking ID from your confirmation to view it." : "ይህ ቦታ ማስያዣ አስቀድሞ ተከፍሏል። ለማየት የቦታ ማስያዣ ቁጥርዎን ይጠቀሙ።");
          return;
        }
        const message =
          record && typeof record.error === "string"
            ? record.error
            : "Could not start your booking.";
        throw new Error(message);
      }
      if (
        typeof result !== "object" ||
        result === null ||
        typeof (result as Record<string, unknown>).bookingId !== "string"
      ) {
        throw new Error("The booking service did not return a booking ID.");
      }
      const paymentResult = result as unknown as {
        bookingId: string;
        requestKey?: string;
        totalEtb: number;
        lockExpiresAt?: string;
      };
      const savedRequestKey =
        typeof paymentResult.requestKey === "string" && paymentResult.requestKey
          ? paymentResult.requestKey
          : key;
      const savedPending: PendingBookingRecord = {
        requestKey: savedRequestKey,
        bookingId: paymentResult.bookingId,
        tripId: selectedTrip.tripId,
        phone: phone.trim(),
        quantity: qty,
        names: trimmedNames,
        totalEtb: Number(paymentResult.totalEtb),
        routeName: routeById.get(selectedTrip.routeId)?.name ?? selectedTrip.routeId,
        departureLabel: `${formatTime(selectedTrip.launchHour, selectedTrip.launchMinute)} ${selectedTrip.periodLabel}`,
        lockExpiresAt: paymentResult.lockExpiresAt ?? undefined,
      };
      writePendingBooking(savedPending);
      setPendingBooking(savedPending);
      setPaymentStep("verified");
      setIsSubmittingBooking(false);
    } catch (error) {
      setBookingError(
        error instanceof Error ? error.message : "Could not start your booking."
      );
      setIsSubmittingBooking(false);
    }
  };

  const verifyPayment = async (bank: "telebirr" | "cbe", transactionNumber: string) => {
    setVerifyError("");
    setPaymentStep("verifying");

    // A single serverless request can only wait about a minute for the bank.
    // The server already retries transient bank outages inside that window; if
    // the bank is still unreachable we silently start a fresh request so the
    // passenger keeps seeing progress instead of an alarming error. We stop
    // only on a definitive outcome (verified, or "no payment with this
    // reference") or once the overall grace window is exhausted. Retries are
    // safe because the endpoint is idempotent for a given booking.
    const CLIENT_MAX_ATTEMPTS = 6;
    const CLIENT_VERIFY_BUDGET_MS = 150_000;
    const CLIENT_RETRY_BACKOFF_MS = 1_000;
    const clientStartedAt = Date.now();

    try {
      for (let attempt = 1; attempt <= CLIENT_MAX_ATTEMPTS; attempt += 1) {
        const response = await fetch("/api/payments/verify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            bank,
            transactionNumber,
            bookingId: pendingBooking?.bookingId,
          }),
        });
        let result: unknown;
        try {
          result = await response.json();
        } catch {
          throw new Error("The verification service returned an invalid response.");
        }
        if (!response.ok) {
          const record = result as { error?: string; code?: string; expected?: number; received?: number } | null;
          if (record?.code === "DUPLICATE_REFERENCE") {
            throw new Error("This transaction reference has already been used.");
          }
          if (record?.code === "AMOUNT_MISMATCH") {
            throw new Error(`Amount mismatch. Expected ${record.expected} ETB, received ${record.received} ETB.`);
          }
          if (record?.code === "RECEIVER_MISMATCH") {
            throw new Error("Receiver account does not match our account.");
          }
          if (record?.code === "BOOKING_NOT_FOUND" || record?.code === "BOOKING_INACTIVE") {
            // The booking is gone or dead; drop it and send the passenger back
            // to the booking form to start over.
            clearPendingBooking();
            setPendingBooking(null);
            setTransactionRef("");
            setBookingError(record.error ?? (lang === "EN" ? "Please start a new booking." : "አዲስ ቦታ ማስያዝ ይጀምሩ።"));
            setPaymentStep("idle");
            return;
          }
          // The bank was slow or briefly unavailable. That says nothing about
          // the payment itself, so keep trying quietly instead of showing the
          // passenger a scary error.
          if (record?.code === "CHECK_ET_TIMEOUT" || record?.code === "CHECK_ET_UNAVAILABLE") {
            const withinBudget = Date.now() - clientStartedAt < CLIENT_VERIFY_BUDGET_MS;
            if (attempt < CLIENT_MAX_ATTEMPTS && withinBudget) {
              await new Promise((resolve) => setTimeout(resolve, CLIENT_RETRY_BACKOFF_MS));
              continue;
            }
          }
          throw new Error(record?.error ?? "Payment verification failed.");
        }
        if (
          typeof result !== "object" ||
          result === null ||
          typeof (result as Record<string, unknown>).verified !== "boolean"
        ) {
          throw new Error("The verification service returned an invalid response.");
        }
        const verification = result as unknown as {
          verified: boolean;
          bookingId?: string;
          status?: string;
          reason?: string;
          amount?: number;
          payerName?: string | null;
        };
        if (!verification.verified) {
          throw new Error(verifyReasonMessage(verification.reason));
        }
        const confirmedBookingId = verification.bookingId ?? pendingBooking?.bookingId ?? "";
        clearPendingBooking();
        setPendingBooking(null);
        setPaymentResult({
          bookingId: confirmedBookingId,
          amount: typeof verification.amount === "number" ? verification.amount : null,
          payerName: typeof verification.payerName === "string" ? verification.payerName : null,
        });
        setPaymentStep("success");
        return;
      }
    } catch (error) {
      // Keep the passenger on the verification card so the failure reason is
      // visible and they can correct the reference and retry.
      setPaymentStep("verified");
      setVerifyError(error instanceof Error ? error.message : (lang === "EN" ? "Verification failed. Please try again." : "ማረጋገጥ አልተሳካም። እንደገና ይሞክሩ።"));
    }
  };

  const viewConfirmedTicket = () => {
    if (!paymentResult?.bookingId) return;
    router.push(`/booking/confirmation?bookingId=${encodeURIComponent(paymentResult.bookingId)}`);
  };

  const changeQty = (n: number) => {
    const bounded = Math.max(1, Math.min(4, n));
    setQty(bounded);
    setBookingError("");
    setNames((prev) => {
      const next = prev.slice(0, bounded);
      while (next.length < bounded) next.push("");
      return next;
    });
  };

  if (mode === "admin-passenger" && (!hydrated || !storedAdminSession)) {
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
            <SupportCenter mode="PASSENGER" terminalId={originTerminalId} lang={lang} />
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
                : `${originNameAm} ክልላዊ ተርሚናል`}
            </p>
            <h1>
              {lang === "EN"
                ? "Where are you travelling?"
                : "የት ነው የሚጓዙት?"}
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
                    setPassengerOrigin(e.target.value);
                    setDestination("all");
                    setVehicleFilter("all");
                  }}
                  disabled={Boolean(adminSession)}
                >
                  {adminSession ? (
                    <option value={originTerminalId}>{originName}</option>
                  ) : (
                    originTerminals.map((terminal) => (
                      <option key={terminal.code} value={terminal.code}>
                        {lang === "EN" ? terminal.name : terminal.nameAm}
                      </option>
                    ))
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

          {scheduleError ? (
            <div className="empty-state" role="alert">
              <p>{scheduleError}</p>
            </div>
          ) : !scheduleLoaded ? (
            <div className="empty-state" role="status">
              <p>{lang === "EN" ? "Loading departures…" : "ጉዞዎችን በመጫን ላይ…"}</p>
            </div>
          ) : trips.length === 0 ? (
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
                const route = routeById.get(trip.routeId)!;
                const vehicle = trip.vehicle;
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
          {pendingBooking && (
            <div
              className="help-card"
              style={{
                marginBottom: 12,
                border: "1px solid #fde68a",
                background: "#fffbeb",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <strong style={{ fontSize: 13 }}>
                    {pendingStale
                      ? lang === "EN" ? "Payment lock expired" : "የክፍያ ጊዜ አልፏል"
                      : lang === "EN" ? "Pending payment" : "በመጠባበቅ ላይ ያለ ክፍያ"}
                  </strong>
                  <p style={{ margin: "4px 0 0", color: "#92400e", fontSize: 12 }}>
                    {pendingStale
                      ? lang === "EN"
                        ? "Your booking lock expired. Update your details and continue to get a new one."
                        : "የቦታ ማስያዣ ጊዜዎ አልፏል። መረጃዎን አዘምነው አዲስ ለማግኘት ይቀጥሉ።"
                      : `${pendingBooking.routeName} · ${pendingBooking.departureLabel} · ${pendingBooking.totalEtb} ETB`}
                  </p>
                </div>
                <button
                  className="primary-button"
                  style={{ width: "auto", padding: "0 14px", height: 38 }}
                  onClick={() => {
                    const pending = readPendingBooking();
                    if (!pending) return;
                    const trip = scheduleTrips.find(
                      (item) => item.tripId === pending.tripId
                    );
                    if (!trip) {
                      setBookingError(lang === "EN" ? "This pending trip is not currently loaded. Change the travel day or filter and try again." : "ይህ በመጠባበቅ ላይ ያለ ጉዞ አሁን አልተጫነም። የጉዞ ቀን ወይም ማጣሪያ ይቀይሩ እና እንደገና ይሞክሩ።");
                      return;
                    }
                    if (trip.status === "CANCELLED" || trip.status === "DEPARTED") {
                      clearPendingBooking();
                      setPendingBooking(null);
                      setBookingError(lang === "EN" ? "This pending trip is no longer available." : "ይህ በመጠባበቅ ላይ ያለ ጉዞ አሁን አይገኝም።");
                      return;
                    }
                    if (isPendingCheckoutStale(pending)) {
                      startFreshBooking(pending);
                    } else {
                      applyPendingBooking(pending);
                    }
                  }}
                >
                  {pendingStale
                    ? lang === "EN" ? "Start again" : "እንደገና ጀምር"
                    : lang === "EN" ? "Continue payment" : "ክፍያውን ቀጥል"}
                </button>
              </div>
            </div>
          )}
          <div className="status-card">
            <div className="status-head">
              <span>
                <i /> {lang === "EN" ? "Terminal open" : "ተርሚናል ክፍት"}
              </span>
              <strong>ንጋት</strong>
            </div>
            <p>
              {lang === "EN"
                ? "Booking window opens 6:00 AM EAT"
                : "ቦታ ማስያዝ 12:00 ንጋት ይጀምራል"}
            </p>
            <div className="status-grid">
              <div>
                <strong>{statusTrips.filter((trip) => trip.vehicleId && trip.status !== "CANCELLED").length}</strong>
                <span>
                  {travelDay === "today"
                    ? lang === "EN" ? "Departures today" : "የዛሬ ጉዞዎች"
                    : lang === "EN" ? "Departures tomorrow" : "የነገ ጉዞዎች"}
                </span>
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
                  {lang === "EN" ? "Pay with Telebirr or CBE" : "በቴሌቢር ወይም የኢትዮጵያ ባንክ ይክፈሉ"}
                </strong>
                <p>
                  {lang === "EN"
                    ? "Send money to the account shown, then verify your Transaction Reference ID to confirm your booking."
                    : "የሚታየውን አካውንት በመጠቀም ገንዘብ ይላኩ፣ በመቀጠል ቦታዎን ለማረጋገጥ የትራንዛክሽን ማጣቀሻ ID-ዎን ያረጋግጡ።"}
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
                    ? "Enter your Transaction Reference ID"
                    : "መተግበሪያ ID-ዎን ያስገቡ"}
                </strong>
                <p>
                  {lang === "EN"
                    ? "Check.et verifies your payment instantly against bank records."
                    : "Check.et ክፍያዎን ከባንክ መዝገብ ጋር በማመሳከር ወዲያውኑ ያረጋግጣል።"}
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
                            required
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
                          required
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+251 9…"
                          inputMode="tel"
                        />
                      </label>
                    </div>
                    {paymentStep === "idle" ? (
                      <>
                        {bookingError ? <p role="alert" className="login-error">{bookingError}</p> : null}
                        <div className="total-row">
                          <span>{lang === "EN" ? "Total" : "ጠቅላላ"}</span>
                          <strong>{selectedTrip.fareEtb * qty} ETB</strong>
                        </div>
                        <button
                          className="primary-button"
                          onClick={continueToPayment}
                          disabled={isSubmittingBooking}
                        >
                          {isSubmittingBooking
                            ? (lang === "EN" ? "Creating booking…" : "ቦታ በማስያዝ ላይ…")
                            : (lang === "EN" ? "Continue to payment" : "ወደ ክፍያ ይቀጥሉ")}
                        </button>
                      </>
                    ) : paymentStep === "verifying" ? (
                      <div className="verify-loading">
                        <div className="verify-spinner" aria-hidden="true" />
                        <p>{lang === "EN" ? "Verifying your payment…" : "ክፍያዎን በማረጋገጥ ላይ…"}</p>
                        <span className="verify-loading-hint">
                          {lang === "EN"
                            ? "Please keep this page open. Bank checks can take a couple of minutes — we keep trying for you."
                            : "እባክዎ ገጹን አትዘግቱ። የባንክ ማረጋገጫ እስከ ሁለት ደቂቃ ሊወስድ ይችላል — እኛ መሞከራችንን እንቀጥላለን።"}
                        </span>
                      </div>
                    ) : paymentStep === "success" ? (
                      <div className="verify-result success" role="status">
                        <div className="verify-result-mark">✓</div>
                        <h3>{lang === "EN" ? "Payment confirmed" : "ክፍያው ተረጋግጧል"}</h3>
                        <p>
                          {lang === "EN"
                            ? "Your seats are confirmed. Keep your booking ID for boarding."
                            : "ቦታዎችዎ ተረጋግጠዋል። ለመሳፈር የቦታ ማስያዣ ቁጥርዎን ይያዙ።"}
                        </p>
                        {paymentResult?.amount != null && (
                          <p>
                            {lang === "EN" ? "Paid" : "የተከፈለ"}:{" "}
                            <strong>{paymentResult.amount} ETB</strong>
                            {paymentResult.payerName ? ` · ${paymentResult.payerName}` : ""}
                          </p>
                        )}
                        {paymentResult?.bookingId && (
                          <div className="verify-result-ref">
                            {lang === "EN" ? "Booking ID" : "የቦታ ማስያዣ ቁጥር"}: {paymentResult.bookingId}
                          </div>
                        )}
                        <button className="primary-button" onClick={viewConfirmedTicket}>
                          {lang === "EN" ? "View my ticket" : "ትኬቴን ይመልከቱ"}
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="total-row">
                          <span>{lang === "EN" ? "Total" : "ጠቅላላ"}</span>
                          <strong>{selectedTrip.fareEtb * qty} ETB</strong>
                        </div>
                        <div className="verify-card">
                          <p className="verify-eyebrow">
                            {lang === "EN" ? "Verify your payment" : "ክፍያዎን ያረጋግጡ"}
                          </p>
                          <p className="verify-hint">
                            {lang === "EN"
                              ? "Send money to one of the accounts below, then enter your Transaction Reference ID (e.g. DLL7VB5QOF)."
                              : "ከታች ካሉት አካውንቶች ወደ አንዱ ገንዘብ ይላኩ፣ በመቀጠል የትራንዛክሽን ማጣቀሻ ID-ዎን ያስገቡ (ለምሳሌ DLL7VB5QOF)።"}
                          </p>
                          <div className="verify-accounts">
                            <div className="verify-account">
                              <span className="verify-account-label">
                                {lang === "EN" ? "Telebirr" : "ቴሌብር"}
                              </span>
                              <span className="verify-account-value">
                                {process.env.NEXT_PUBLIC_TELEBIRR_ACCOUNT ?? "0912345678"}
                              </span>
                            </div>
                            <div className="verify-account">
                              <span className="verify-account-label">
                                {lang === "EN" ? "CBE" : "የኢትዮጵያ ባንክ"}
                              </span>
                              <span className="verify-account-value">
                                {process.env.NEXT_PUBLIC_CBE_ACCOUNT ?? "1000876543218"}
                              </span>
                            </div>
                          </div>
                          <div className="verify-field">
                            <label>
                              <span>
                                {lang === "EN" ? "Transaction Reference ID" : "የትራንዛክሽን መለያ ቁጥር"}
                              </span>
                            </label>
                            <input
                              required
                              autoCapitalize="characters"
                              spellCheck={false}
                              value={transactionRef}
                              onChange={(e) => setTransactionRef(e.target.value.toUpperCase())}
                              placeholder="DLL7VB5QOF"
                              maxLength={20}
                            />
                            <div className="verify-bank-select">
                              <label>
                                <span>{lang === "EN" ? "Payment method" : "የክፍያ አማራጭ"}</span>
                              </label>
                              <select value={selectedBank} onChange={(e) => setSelectedBank(e.target.value as "telebirr" | "cbe")}>
                                <option value="telebirr">{lang === "EN" ? "Telebirr" : "ቴሌብር"}</option>
                                <option value="cbe">{lang === "EN" ? "CBE" : "የኢትዮጵያ ባንክ"}</option>
                              </select>
                            </div>
                          </div>
                          {verifyError ? (
                            <p role="alert" className="verify-alert error">{verifyError}</p>
                          ) : null}
                          <button
                            className="primary-button"
                            onClick={() => {
                              if (!pendingBooking?.bookingId) return;
                              verifyPayment(selectedBank, transactionRef);
                            }}
                            disabled={!transactionRef.trim()}
                          >
                            {lang === "EN" ? "Verify Payment" : "ክፍያውን ያረጋግጡ"}
                          </button>
                          <button
                            className="secondary-button"
                            onClick={() => setPaymentStep("idle")}
                          >
                            {lang === "EN" ? "Change details" : "ዝርዝሮችን ቀይር"}
                          </button>
                        </div>
                      </>
                    )}
            </>
          </aside>
        </div>
      )}
    </main>
  );
}
