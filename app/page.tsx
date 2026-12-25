"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BusFront,
  CalendarDays,
  Check,
  Clock3,
  MapPin,
  QrCode,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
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
import { useDialogA11y } from "@/app/components/use-dialog-a11y";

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

  const startFreshBooking = async (pending: PendingBookingRecord) => {
    clearPendingBooking();
    setPendingBooking(null);

    const trip = scheduleTrips.find((item) => item.tripId === pending.tripId);
    if (!trip) {
      setBookingError(
        lang === "EN"
          ? "This pending trip is not currently loaded. Change the travel day or filter and try again."
          : "ይህ በመጠባበቅ ላይ ያለ ጉዞ አሁን አልተጫነም። የጉዞ ቀን ወይም ማጣሪያ ይቀይሩ እና እንደገና ይሞክሩ።"
      );
      return;
    }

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

    const trimmedNames = pending.names.map((name) => name.trim());
    const key = crypto.randomUUID();
    setIsSubmittingBooking(true);
    try {
      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tripId: trip.tripId,
          requestKey: key,
          passengerNames: trimmedNames,
          phone: pending.phone.trim(),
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
          setBookingError(
            lang === "EN"
              ? "This booking is already paid. Use the booking ID from your confirmation to view it."
              : "ይህ ቦታ ማስያዣ አስቀድሞ ተከፍሏል። ለማየት የቦታ ማስያዣ ቁጥርዎን ይጠቀሙ።"
          );
          setIsSubmittingBooking(false);
          return;
        }
        throw new Error(record?.error ?? "Could not start your booking.");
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
        tripId: trip.tripId,
        phone: pending.phone.trim(),
        quantity: pending.quantity,
        names: pending.names,
        totalEtb: Number(paymentResult.totalEtb),
        routeName: routeById.get(trip.routeId)?.name ?? trip.routeId,
        departureLabel: `${formatTime(trip.launchHour, trip.launchMinute)} ${trip.periodLabel}`,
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

  const bookingDialog = useDialogA11y<HTMLDivElement>(
    Boolean(selectedTrip && selectedRoute && selectedVehicle),
    closeBooking
  );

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
    <main className="min-h-screen bg-background text-foreground">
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
                type="button"
                className={lang === "EN" ? "active" : ""}
                onClick={() => setLang("EN")}
              >
                EN
              </button>
              <button
                type="button"
                className={lang === "አማ" ? "active" : ""}
                onClick={() => setLang("አማ")}
              >
                አማ
              </button>
            </div>
          </>
        }
      />

      <section className="hero relative overflow-hidden border-b border-border bg-card">
        <div className="journey-motif" aria-hidden="true" />
        <div className="relative mx-auto w-full max-w-[1200px] px-5 pb-10 pt-10 sm:px-8 sm:pb-14 sm:pt-14">
          <div className="mb-7 max-w-2xl">
            <p className="eyebrow">
              {lang === "EN"
                ? `${originName} regional terminal`
                : `${originNameAm} ክልላዊ ተርሚናል`}
            </p>
            <h1 className="text-4xl font-semibold leading-[1.05] tracking-[-0.045em] text-foreground sm:text-5xl lg:text-[56px]">
              {lang === "EN"
                ? "Where are you travelling?"
                : "የት ነው የሚጓዙት?"}
            </h1>
          </div>

          <div className="search-card relative grid gap-1 rounded-2xl border border-border bg-card p-2 shadow-(--shadow-lift) sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)_minmax(0,1.15fr)_auto]">
            {/* origin — fixed */}
            <label className="min-w-0 cursor-pointer rounded-xl px-3.5 py-2.5 transition-colors hover:bg-secondary focus-within:bg-secondary">
              <span className="mb-2.5 block text-[11px] font-medium text-muted-foreground">
                {lang === "EN" ? "From" : "መነሻ"}
              </span>
              <span className="flex min-w-0 items-center gap-2.5 text-muted-foreground">
                <MapPin size={18} className="shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <select
                    className="min-h-6 w-full min-w-0 border-0 bg-transparent p-0 text-[13px] font-semibold text-foreground disabled:cursor-not-allowed disabled:opacity-70"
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
                </span>
              </span>
            </label>

            {/* destination */}
            <label className="min-w-0 cursor-pointer rounded-xl px-3.5 py-2.5 transition-colors hover:bg-secondary focus-within:bg-secondary">
              <span className="mb-2.5 block text-[11px] font-medium text-muted-foreground">
                {lang === "EN" ? "To" : "መድረሻ"}
              </span>
              <span className="flex min-w-0 items-center gap-2.5 text-muted-foreground">
                <MapPin size={18} className="shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <select
                    className="min-h-6 w-full min-w-0 border-0 bg-transparent p-0 text-[13px] font-semibold text-foreground"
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
                </span>
              </span>
            </label>

            {/* travel day — TODAY or TOMORROW only */}
            <label className="min-w-0 cursor-pointer rounded-xl px-3.5 py-2.5 transition-colors hover:bg-secondary focus-within:bg-secondary">
              <span className="mb-2.5 block text-[11px] font-medium text-muted-foreground">
                {lang === "EN" ? "Travel date" : "የጉዞ ቀን"}
              </span>
              <span className="flex min-w-0 items-center gap-2.5 text-muted-foreground">
                <CalendarDays size={18} className="shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <select
                    className="min-h-6 w-full min-w-0 border-0 bg-transparent p-0 text-[13px] font-semibold text-foreground"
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
                </span>
              </span>
            </label>

            <button
              type="button"
              className="inline-flex min-h-12 items-center justify-center gap-2 self-stretch rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 sm:mb-2 sm:self-end"
              aria-label="Search trips"
            >
              <Search size={18} aria-hidden="true" />
              <span>{lang === "EN" ? "Search" : "ፈልግ"}</span>
            </button>
          </div>
        </div>
      </section>

      <section className="mx-auto grid w-full max-w-[1200px] gap-8 px-5 py-9 sm:px-8 sm:py-12 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
        <div className="min-w-0">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="eyebrow">
                {travelDay === "today"
                  ? lang === "EN"
                    ? "Today's departures"
                    : "የዛሬ ጉዞዎች"
                  : lang === "EN"
                  ? "Tomorrow's departures"
                  : "የነገ ጉዞዎች"}
              </p>
              <h2 className="text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-[28px]">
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
            <label className="filter-wrap flex shrink-0 items-center gap-2.5 text-xs text-muted-foreground">
              <span className="font-medium">{lang === "EN" ? "Vehicle" : "ተሸከርካሪ"}</span>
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
            <div className="grid gap-3">
              {trips.map((trip) => {
                const route = routeById.get(trip.routeId)!;
                const vehicle = trip.vehicle;
                const isFull = trip.status === "FULL" || trip.remainingSeats === 0;
                const isScarce = trip.remainingSeats > 0 && trip.remainingSeats <= 3;
                return (
                  <article
                    key={trip.tripId}
                    className="grid gap-4 rounded-2xl border border-border bg-card p-4 shadow-(--shadow-card) transition-shadow hover:shadow-(--shadow-lift) sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5"
                  >
                    <div className="flex min-w-0 flex-wrap items-start gap-x-6 gap-y-4">
                      <div className="w-[84px] shrink-0">
                        <strong className="block text-2xl font-semibold leading-none tracking-[-0.04em] text-foreground">
                          {formatTime(trip.launchHour, trip.launchMinute)}
                        </strong>
                        <span className="mt-1.5 block text-xs text-muted-foreground">
                          {trip.periodLabel}
                        </span>
                        {trip.status === "DELAYED" && (
                          <span className="mt-1.5 inline-flex items-center rounded-full bg-highlight/25 px-2 py-0.5 text-[10px] font-semibold text-foreground">
                            +{trip.delayMinutes}min
                          </span>
                        )}
                      </div>

                      <div className="flex min-w-[140px] flex-1 items-start gap-2.5">
                        <span
                          className="mt-1.5 block size-2.5 shrink-0 rounded-full border-[3px] border-primary bg-card"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <h3 className="text-[15px] font-semibold leading-snug tracking-[-0.015em] text-foreground">
                            {lang === "EN" ? route.destination : route.destinationAm}
                          </h3>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {lang === "EN" ? route.destinationAm : route.destination}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <span
                          className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary"
                          aria-hidden="true"
                        >
                          <BusFront size={18} />
                        </span>
                        <div>
                          <strong className="block text-xs font-semibold text-foreground">
                            {lang === "EN"
                              ? vehicle.type === "BUS"
                                ? "Regional Bus"
                                : "Minibus"
                              : vehicle.type === "BUS"
                              ? "አውቶብስ"
                              : "ሚኒባስ"}
                          </strong>
                          <span className="mt-0.5 block text-[11px] text-muted-foreground">
                            {vehicle.plateNumber}
                          </span>
                        </div>
                      </div>

                      <div className="min-w-[88px]">
                        {isFull ? (
                          <>
                            <strong className="inline-flex items-center gap-1.5 rounded-full bg-highlight/25 px-2 py-0.5 text-[11px] font-semibold text-foreground">
                              <span className="size-1.5 rounded-full bg-highlight" aria-hidden="true" />
                              ሙሉ / FULL
                            </strong>
                            <span className="mt-1 block text-[11px] text-muted-foreground">
                              {lang === "EN"
                                ? "Seats may reopen shortly"
                                : "ቦታ ሊለቀቅ ይችላል"}
                            </span>
                          </>
                        ) : (
                          <>
                            <strong
                              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                                isScarce ? "text-foreground" : "text-success"
                              }`}
                            >
                              {isScarce ? (
                                <span className="size-1.5 rounded-full bg-highlight" aria-hidden="true" />
                              ) : null}
                              {trip.remainingSeats}{" "}
                              {lang === "EN" ? "seats" : "ቦታዎች"}
                            </strong>
                            <span
                              className={`mt-1 block text-[11px] ${
                                isScarce ? "text-foreground" : "text-muted-foreground"
                              }`}
                            >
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
                    </div>

                    <div className="flex items-center justify-between gap-4 border-t border-border pt-4 sm:flex-col sm:items-end sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
                      <div className="text-left sm:text-right">
                        <strong className="block text-2xl font-semibold leading-none tracking-[-0.04em] text-foreground">
                          {trip.fareEtb}{" "}
                          <small className="text-[11px] font-medium tracking-normal text-muted-foreground">
                            ETB
                          </small>
                        </strong>
                        <span className="mt-1 block text-[11px] text-muted-foreground">
                          {lang === "EN" ? "per passenger" : "በአንድ ሰው"}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="inline-flex h-10 min-w-[92px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:bg-secondary disabled:text-muted-foreground"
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
                        {!isFull ? <ArrowRight size={14} aria-hidden="true" /> : null}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <aside className="grid min-w-0 gap-4">
          {pendingBooking && (
            <div className="rounded-2xl border border-highlight/50 bg-highlight/15 p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <strong className="block text-[13px] font-semibold text-foreground">
                    {pendingStale
                      ? lang === "EN" ? "Payment lock expired" : "የክፍያ ጊዜ አልፏል"
                      : lang === "EN" ? "Pending payment" : "በመጠባበቅ ላይ ያለ ክፍያ"}
                  </strong>
                  <p className="mt-1 text-xs leading-relaxed text-foreground/80">
                    {pendingStale
                      ? lang === "EN"
                        ? "Your booking lock expired. Update your details and continue to get a new one."
                        : "የቦታ ማስያዣ ጊዜዎ አልፏል። መረጃዎን አዘምነው አዲስ ለማግኘት ይቀጥሉ።"
                      : `${pendingBooking.routeName} · ${pendingBooking.departureLabel} · ${pendingBooking.totalEtb} ETB`}
                  </p>
                </div>
                <button
                  type="button"
                  className="inline-flex h-10 w-full shrink-0 items-center justify-center rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 sm:w-auto"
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

          <section className="rounded-2xl bg-primary p-5 text-primary-foreground shadow-(--shadow-card)">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-xs font-medium">
                <span className="size-2 rounded-full bg-highlight" aria-hidden="true" />
                {lang === "EN" ? "Terminal open" : "ተርሚናል ክፍት"}
              </span>
              <strong className="text-sm font-semibold text-highlight">ንጋት</strong>
            </div>
            <p className="mt-3 border-b border-primary-foreground/20 pb-4 text-xs leading-relaxed text-primary-foreground/75">
              {lang === "EN"
                ? "Booking window opens 6:00 AM EAT"
                : "ቦታ ማስያዝ 12:00 ንጋት ይጀምራል"}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-4">
              <div>
                <strong className="block text-2xl font-semibold tracking-[-0.04em]">
                  {statusTrips.filter((trip) => trip.vehicleId && trip.status !== "CANCELLED").length}
                </strong>
                <span className="mt-1 block text-[11px] text-primary-foreground/70">
                  {travelDay === "today"
                    ? lang === "EN" ? "Departures today" : "የዛሬ ጉዞዎች"
                    : lang === "EN" ? "Departures tomorrow" : "የነገ ጉዞዎች"}
                </span>
              </div>
              <div className="border-l border-primary-foreground/20 pl-4">
                <strong className="block text-2xl font-semibold tracking-[-0.04em]">
                  {statusTrips.filter((trip) => trip.status === "FULL").length}
                </strong>
                <span className="mt-1 block text-[11px] text-primary-foreground/70">
                  {lang === "EN" ? "Full trips" : "ሙሉ ጉዞዎች"}
                </span>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-5 shadow-(--shadow-card)">
            <h3 className="mb-4 text-sm font-semibold tracking-[-0.02em] text-foreground">
              {lang === "EN" ? "Before you travel" : "ከመጓዝዎ በፊት"}
            </h3>
            <div className="grid gap-4">
              <div className="flex gap-3">
                <span
                  className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary"
                  aria-hidden="true"
                >
                  <ShieldCheck size={18} />
                </span>
                <div className="min-w-0">
                  <strong className="block text-xs font-semibold leading-relaxed text-foreground">
                    {lang === "EN" ? "Pay with Telebirr or CBE" : "በቴሌቢር ወይም የኢትዮጵያ ባንክ ይክፈሉ"}
                  </strong>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {lang === "EN"
                      ? "Send money to the account shown, then verify your Transaction Reference ID to confirm your booking."
                      : "የሚታየውን አካውንት በመጠቀም ገንዘብ ይላኩ፣ በመቀጠል ቦታዎን ለማረጋገጥ የትራንዛክሽን ማጣቀሻ ID-ዎን ያረጋግጡ።"}
                  </p>
                </div>
              </div>
              <div className="flex gap-3">
                <span
                  className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary"
                  aria-hidden="true"
                >
                  <QrCode size={18} />
                </span>
                <div className="min-w-0">
                  <strong className="block text-xs font-semibold leading-relaxed text-foreground">
                    {lang === "EN"
                      ? "Enter your Transaction Reference ID"
                      : "መተግበሪያ ID-ዎን ያስገቡ"}
                  </strong>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {lang === "EN"
                      ? "Check.et verifies your payment instantly against bank records."
                      : "Check.et ክፍያዎን ከባንክ መዝገብ ጋር በማመሳከር ወዲያውኑ ያረጋግጣል።"}
                  </p>
                </div>
              </div>
              <div className="flex gap-3">
                <span
                  className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary"
                  aria-hidden="true"
                >
                  <Clock3 size={18} />
                </span>
                <div className="min-w-0">
                  <strong className="block text-xs font-semibold leading-relaxed text-foreground">
                    {lang === "EN" ? "Arrive on time" : "ወቅቱን ጠብቀው ይምጡ"}
                  </strong>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {lang === "EN"
                      ? "Be at the terminal before launch"
                      : "ከጉዞ በፊት ተርሚናል ይድረሱ"}
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Route quick-glance */}
          <section className="rounded-2xl border border-border bg-card p-5 shadow-(--shadow-card)">
            <h3 className="mb-3 text-sm font-semibold tracking-[-0.02em] text-foreground">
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
            <div className="grid gap-1">
              {visibleRoutes.map((r) => (
                <button
                  key={r.routeId}
                  type="button"
                  className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-secondary"
                  onClick={() => setDestination(r.routeId)}
                >
                  <span
                    className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-muted-foreground"
                    aria-hidden="true"
                  >
                    <BusFront size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block text-xs font-semibold text-foreground">
                      {lang === "EN" ? r.destination : r.destinationAm}
                    </strong>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">
                      {r.distanceKm} km ·{" "}
                      {lang === "EN"
                        ? `from ${r.defaultFareBus} ETB`
                        : `ከ ${r.defaultFareBus} ብር`}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        </aside>
      </section>

      {/* ── Booking overlay ───────────────────────────────────────────── */}
      {selectedTrip && selectedRoute && selectedVehicle && (
        <div
          ref={bookingDialog.ref}
          className="booking-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Ticket booking"
        >
          <button
            type="button"
            className="overlay-backdrop"
            onClick={closeBooking}
            aria-label="Close booking"
          />
          <aside className="booking-panel">
            <div className="panel-head">
              <div className="min-w-0">
                <p className="eyebrow dark">
                  {lang === "EN" ? "New booking" : "አዲስ ቦታ ማስያዝ"}
                </p>
                <h2>
                  {selectedRoute.name}
                </h2>
              </div>
              <button
                type="button"
                className="close-button"
                data-autofocus
                onClick={closeBooking}
                aria-label="Close"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/60 px-4 py-3">
              <span className="text-xs text-muted-foreground">
                {selectedVehicle.type === "BUS"
                  ? "Regional Bus"
                  : "Minibus"}{" "}
                · {selectedVehicle.plateNumber}
              </span>
              <strong className="text-sm font-semibold text-foreground">
                {formatTime(selectedTrip.launchHour, selectedTrip.launchMinute)}{" "}
                {selectedTrip.periodLabel}
              </strong>
            </div>

            <div className="flex items-center justify-between gap-4 py-5">
              <div>
                <strong className="block text-sm font-semibold text-foreground">
                  {lang === "EN" ? "Passengers" : "ተሳፋሪዎች"}
                </strong>
                <span className="mt-1 block text-[11px] text-muted-foreground">
                  {lang === "EN"
                    ? "Maximum 4 per phone"
                    : "ከአንድ ስልክ ቢበዛ 4"}
                </span>
              </div>
              <div className="inline-flex h-10 shrink-0 items-center overflow-hidden rounded-xl border border-border bg-card">
                <button
                  type="button"
                  className="grid h-10 w-10 place-items-center text-base text-foreground transition-colors hover:bg-secondary"
                  onClick={() => changeQty(qty - 1)}
                  aria-label={lang === "EN" ? "Decrease passengers" : "ተሳፋሪዎችን ቀንስ"}
                >
                  −
                </button>
                <strong className="w-8 text-center text-sm font-semibold text-foreground">
                  {qty}
                </strong>
                <button
                  type="button"
                  className="grid h-10 w-10 place-items-center text-base text-foreground transition-colors hover:bg-secondary"
                  onClick={() => changeQty(qty + 1)}
                  aria-label={lang === "EN" ? "Increase passengers" : "ተሳፋሪዎችን ጨምር"}
                >
                  +
                </button>
              </div>
            </div>

            <div className="form-fields flex flex-col gap-4">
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
              <div className="mt-5">
                {bookingError ? (
                  <p role="alert" className="login-error mb-4">
                    {bookingError}
                  </p>
                ) : null}
                <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
                  <span className="text-sm text-muted-foreground">
                    {lang === "EN" ? "Total" : "ጠቅላላ"}
                  </span>
                  <strong className="text-2xl font-semibold tracking-[-0.04em] text-foreground">
                    {selectedTrip.fareEtb * qty} ETB
                  </strong>
                </div>
                <button
                  type="button"
                  className="primary-button mt-4"
                  onClick={continueToPayment}
                  disabled={isSubmittingBooking}
                >
                  {isSubmittingBooking
                    ? lang === "EN" ? "Creating booking…" : "ቦታ በማስያዝ ላይ…"
                    : lang === "EN" ? "Continue to payment" : "ወደ ክፍያ ይቀጥሉ"}
                </button>
              </div>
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
                <div className="verify-result-mark">
                  <Check size={26} strokeWidth={2.5} aria-hidden="true" />
                </div>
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
                <button
                  type="button"
                  className="primary-button"
                  onClick={viewConfirmedTicket}
                >
                  {lang === "EN" ? "View my ticket" : "ትኬቴን ይመልከቱ"}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <>
                <div className="mt-5 flex items-center justify-between gap-4 border-t border-border pt-4">
                  <span className="text-sm text-muted-foreground">
                    {lang === "EN" ? "Total" : "ጠቅላላ"}
                  </span>
                  <strong className="text-2xl font-semibold tracking-[-0.04em] text-foreground">
                    {selectedTrip.fareEtb * qty} ETB
                  </strong>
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
                    <label htmlFor="transaction-reference">
                      <span>
                        {lang === "EN" ? "Transaction Reference ID" : "የትራንዛክሽን መለያ ቁጥር"}
                      </span>
                    </label>
                    <input
                      id="transaction-reference"
                      required
                      autoCapitalize="characters"
                      spellCheck={false}
                      value={transactionRef}
                      onChange={(e) => setTransactionRef(e.target.value.toUpperCase())}
                      placeholder="DLL7VB5QOF"
                      maxLength={20}
                    />
                    <div className="verify-bank-select">
                      <label htmlFor="payment-method">
                        <span>{lang === "EN" ? "Payment method" : "የክፍያ አማራጭ"}</span>
                      </label>
                      <select
                        id="payment-method"
                        value={selectedBank}
                        onChange={(e) => setSelectedBank(e.target.value as "telebirr" | "cbe")}
                      >
                        <option value="telebirr">{lang === "EN" ? "Telebirr" : "ቴሌብር"}</option>
                        <option value="cbe">{lang === "EN" ? "CBE" : "የኢትዮጵያ ባንክ"}</option>
                      </select>
                    </div>
                  </div>
                  {verifyError ? (
                    <p role="alert" className="verify-alert error">{verifyError}</p>
                  ) : null}
                  <button
                    type="button"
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
                    type="button"
                    className="secondary-button"
                    onClick={() => setPaymentStep("idle")}
                  >
                    {lang === "EN" ? "Change details" : "ዝርዝሮችን ቀይር"}
                  </button>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}
