import { NextResponse } from "next/server";
import { verifyCheckEtTransaction, VerifiedPayment, CheckEtError } from "@/lib/server/check-et";
import {
  normalizeTelebirrTimestamp,
  parseGatewayTimestamp,
  classifyPaymentTime,
  resolvePaymentStatus,
  type PaymentFreshness,
} from "@/lib/server/time";
import { getPostgresPool } from "@/lib/server/db";

// Check.et's Telebirr lookup can take well over 15s. Allow the route enough
// time to finish the upstream call before the platform terminates it.
export const maxDuration = 60;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type BookingRow = {
  booking_id: string;
  trip_id: string;
  ticket_quantity: number;
  total_etb: string;
  status: string;
  lock_expires_at: Date | null;
};

type PaymentRow = {
  payment_id: string;
  booking_id: string;
  status: string;
  provider_reference: string | null;
};

const CONFIRMED_BOOKING_STATUSES = new Set(["PAID", "PARTIALLY_BOARDED", "BOARDED"]);
const INACTIVE_BOOKING_STATUSES = new Set(["CANCELLED", "EXPIRED", "REFUNDED", "NO_SHOW"]);

function getReceiverAccount(bank: string): string | null {
  if (bank === "cbe") {
    return process.env.CHECK_ET_CBE_ACCOUNT?.trim() || null;
  }
  if (bank === "telebirr") {
    return process.env.CHECK_ET_TELEBIRR_ACCOUNT?.trim() || null;
  }
  return null;
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (!isRecord(body)) {
    return NextResponse.json({ error: "Unexpected payload shape." }, { status: 400 });
  }

  const bank = typeof body.bank === "string" ? body.bank.trim() : "";
  const transactionNumber =
    typeof body.transactionNumber === "string" ? body.transactionNumber.trim() : "";
  const bookingId =
    typeof body.bookingId === "string" ? body.bookingId.trim() : "";

  if (!bank || !transactionNumber || !bookingId) {
    return NextResponse.json(
      { error: "bank, transactionNumber, and bookingId are required." },
      { status: 400 }
    );
  }

  const configuredReceiver = getReceiverAccount(bank);
  if (!configuredReceiver) {
    return NextResponse.json(
      { error: `No receiving account configured for ${bank}.` },
      { status: 500 }
    );
  }

  const db = getPostgresPool();

  // ── Step 1: Pre-check the booking ────────────────────────────────────────
  // Done before the slow upstream call so retries are idempotent (a payment
  // that already confirmed returns success instead of "already verified").
  let booking: BookingRow;
  try {
    const result = await db.query<BookingRow>(
      `SELECT booking_id, trip_id, ticket_quantity, total_etb, status, lock_expires_at
       FROM bookings
       WHERE booking_id = $1`,
      [bookingId]
    );
    if (result.rowCount === 0) {
      return NextResponse.json(
        {
          error: "We could not find this booking. It may have expired — please start a new booking.",
          code: "BOOKING_NOT_FOUND",
        },
        { status: 404 }
      );
    }
    booking = result.rows[0];
  } catch (error) {
    console.error("Check.et verify: booking lookup failed.", error);
    return NextResponse.json(
      {
        error: "Something went wrong on our side. Your booking is safe — please try again.",
        code: "INTERNAL_ERROR",
      },
      { status: 500 }
    );
  }

  if (CONFIRMED_BOOKING_STATUSES.has(booking.status)) {
    return NextResponse.json({
      verified: true,
      bookingId,
      status: booking.status,
      paymentStatus: "CONFIRMED",
      amount: Number(booking.total_etb),
      currency: "ETB",
      transactionId: transactionNumber,
      transactionDate: null,
      payerName: null,
      receiverName: null,
      bank,
      alreadyConfirmed: true,
    });
  }

  if (INACTIVE_BOOKING_STATUSES.has(booking.status)) {
    return NextResponse.json(
      {
        error: "This booking is no longer active. Please start a new booking.",
        code: "BOOKING_INACTIVE",
      },
      { status: 409 }
    );
  }

  // ── Step 2: Verify with Check.et (retry transient bank outages) ──────────
  // The bank's receipt system is often briefly unavailable ("could not
  // check", "not answering"). Rather than showing the passenger a scary
  // error, retry within the request budget until the bank gives a definitive
  // answer: the payment is verified, or there is no such payment.
  const VERIFY_BUDGET_MS = 52_000;
  const RESERVE_MS = 2_000;
  const ATTEMPT_TIMEOUT_MS = 12_000;
  const MIN_USEFUL_MS = 4_000;
  const MAX_VERIFY_ATTEMPTS = 8;
  const verifyStartedAt = Date.now();

  let verified: VerifiedPayment | null = null;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= MAX_VERIFY_ATTEMPTS; attempt += 1) {
    const remaining = VERIFY_BUDGET_MS - RESERVE_MS - (Date.now() - verifyStartedAt);
    if (remaining < MIN_USEFUL_MS) break;

    // Early attempts fail fast so a stuck request can be retried; once there is
    // not enough budget left for another full attempt, this attempt may use all
    // the remaining time so a slow-but-successful lookup still completes.
    const lastChance = remaining <= ATTEMPT_TIMEOUT_MS * 2;
    const timeoutMs = lastChance ? remaining : ATTEMPT_TIMEOUT_MS;

    try {
      verified = await verifyCheckEtTransaction(
        {
          bank: bank as "telebirr" | "cbe",
          transactionNumber,
          // CBE must be queried with the 13-digit receiving account; Telebirr
          // does not need an account number at all.
          accountNumber: bank === "cbe" ? configuredReceiver : undefined,
        },
        { timeoutMs }
      );
      break;
    } catch (error) {
      if (error instanceof CheckEtError && error.duplicate) {
        // Check.et already verified this reference in an earlier call (for
        // example our previous attempt timed out after Check.et had processed
        // it). Trust the booking amount and continue; the DB duplicate check
        // below still blocks reusing the reference for a different booking.
        verified = {
          transactionId: transactionNumber,
          amount: Number(booking.total_etb),
          currency: "ETB",
          status: "verified",
          transactionDate: null,
          payerName: null,
          receiverName: null,
          bank,
          isDuplicate: false,
        };
        break;
      }

      lastError = error;

      // Only transient failures (bank temporarily unreachable, or a single
      // attempt timing out) are retried; a definitive "no payment with this
      // reference" is returned right away.
      const transient = error instanceof CheckEtError && error.transient;
      if (!transient || attempt >= MAX_VERIFY_ATTEMPTS) break;

      const backoff = Math.min(1_000 * attempt, 3_000);
      if (remaining - backoff < MIN_USEFUL_MS) break;
      await new Promise((resolve) => setTimeout(resolve, backoff));
    }
  }

  if (!verified) {
    const timedOut = lastError instanceof CheckEtError && lastError.timedOut;
    const transient = lastError instanceof CheckEtError && lastError.transient;
    const rawMessage = lastError instanceof Error ? lastError.message : "";

    const message = timedOut
      ? "The bank took too long to respond. Your payment is safe — please wait a moment and try again."
      : transient
        ? "The bank is temporarily unavailable, so we could not verify your payment yet. Your payment is safe — please try again in a moment."
        : rawMessage || "Check.et verification failed.";

    return NextResponse.json(
      {
        error: message,
        code: timedOut
          ? "CHECK_ET_TIMEOUT"
          : transient
            ? "CHECK_ET_UNAVAILABLE"
            : "CHECK_ET_ERROR",
      },
      { status: timedOut ? 504 : transient ? 503 : 400 }
    );
  }

  // ── Step 3: Reject duplicates flagged by Check.et ────────────────────────
  if (verified.isDuplicate) {
    // Cancel the booking and restore seats so the user can start fresh.
    try {
      const cancelClient = await db.connect();
      try {
        await cancelClient.query("BEGIN");
        await cancelClient.query(
          `UPDATE bookings SET status = 'CANCELLED', updated_at = NOW() WHERE booking_id = $1 AND status = 'PENDING_PAYMENT'`,
          [bookingId]
        );
        const bookingRow = await cancelClient.query<{ trip_id: string; ticket_quantity: number }>(
          `SELECT trip_id, ticket_quantity FROM bookings WHERE booking_id = $1`,
          [bookingId]
        );
        if (bookingRow.rowCount && bookingRow.rowCount > 0) {
          await cancelClient.query(
            `UPDATE trip_schedules SET remaining_seats = remaining_seats + $1, updated_at = NOW() WHERE trip_id = $2`,
            [bookingRow.rows[0].ticket_quantity, bookingRow.rows[0].trip_id]
          );
        }
        await cancelClient.query(
          `UPDATE payment_transactions SET status = 'FAILED', webhook_verified_at = NOW() WHERE booking_id = $1 AND status = 'INITIATED'`,
          [bookingId]
        );
        await cancelClient.query("COMMIT");
      } catch {
        await cancelClient.query("ROLLBACK");
      } finally {
        cancelClient.release();
      }
    } catch {
      // ignore cleanup errors
    }
    return NextResponse.json(
      { error: "This transaction reference has already been used.", code: "DUPLICATE_REFERENCE" },
      { status: 409 }
    );
  }

  let client: import("pg").PoolClient;
  try {
    client = await db.connect();
  } catch (error) {
    console.error("Check.et verify: could not acquire a DB connection.", error);
    return NextResponse.json(
      {
        error: "Something went wrong on our side. Your booking is safe — please try again.",
        code: "INTERNAL_ERROR",
      },
      { status: 500 }
    );
  }

  try {
    await client.query("BEGIN");

    // ── Step 4: Lock the booking and its latest payment ─────────────────────
    const bookingResult = await client.query<BookingRow>(
      `SELECT booking_id, trip_id, ticket_quantity, total_etb, status, lock_expires_at
       FROM bookings
       WHERE booking_id = $1
       FOR UPDATE`,
      [bookingId]
    );

    if (bookingResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        {
          error: "We could not find this booking. It may have expired — please start a new booking.",
          code: "BOOKING_NOT_FOUND",
        },
        { status: 404 }
      );
    }

    const locked = bookingResult.rows[0];

    // Idempotency: another request (or the timed-out first attempt) already
    // confirmed this booking — report success instead of re-processing.
    if (CONFIRMED_BOOKING_STATUSES.has(locked.status)) {
      await client.query("COMMIT");
      return NextResponse.json({
        verified: true,
        bookingId,
        status: locked.status,
        paymentStatus: "CONFIRMED",
        amount: Number(locked.total_etb),
        currency: "ETB",
        transactionId: transactionNumber,
        transactionDate: null,
        payerName: verified.payerName,
        receiverName: verified.receiverName,
        bank,
        alreadyConfirmed: true,
      });
    }

    if (INACTIVE_BOOKING_STATUSES.has(locked.status)) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        {
          error: "This booking is no longer active. Please start a new booking.",
          code: "BOOKING_INACTIVE",
        },
        { status: 409 }
      );
    }

    const wasPending = locked.status === "PENDING_PAYMENT";

    const existingResult = await client.query<PaymentRow>(
      `SELECT payment_id, booking_id, status, provider_reference
       FROM payment_transactions
       WHERE booking_id = $1
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [bookingId]
    );

    if ((existingResult.rowCount ?? 0) === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "No payment transaction found for this booking." },
        { status: 404 }
      );
    }

    const existing = existingResult.rows[0];

    // ── Step 5: Duplicate reference check at DB level ───────────────────────
    // A reference must never be applied to more than one booking.
    const byRef = await client.query<{ booking_id: string }>(
      `SELECT booking_id
       FROM payment_transactions
       WHERE provider_reference = $1 AND booking_id <> $2
       LIMIT 1
       FOR UPDATE`,
      [transactionNumber, bookingId]
    );
    if ((byRef.rowCount ?? 0) > 0) {
      // Cancel the booking and restore seats so the user can start fresh.
      await client.query(
        `UPDATE bookings SET status = 'CANCELLED', updated_at = NOW() WHERE booking_id = $1 AND status = 'PENDING_PAYMENT'`,
        [bookingId]
      );
      await client.query(
        `UPDATE trip_schedules SET remaining_seats = remaining_seats + $1, updated_at = NOW() WHERE trip_id = $2`,
        [locked.ticket_quantity, locked.trip_id]
      );
      await client.query(
        `UPDATE payment_transactions SET status = 'FAILED', webhook_verified_at = NOW() WHERE booking_id = $1 AND status = 'INITIATED'`,
        [bookingId]
      );
      await client.query("COMMIT");
      return NextResponse.json(
        { error: "This transaction reference has already been used.", code: "DUPLICATE_REFERENCE" },
        { status: 409 }
      );
    }

    // ── Step 6: Amount check ────────────────────────────────────────────────
    const expectedTotal = Number(locked.total_etb);
    const amountMatches =
      verified.amount >= expectedTotal &&
      verified.amount - expectedTotal <= Math.max(1, expectedTotal * 0.01);

    if (!amountMatches) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        {
          error: `Amount mismatch. Expected ${expectedTotal} ETB, received ${verified.amount} ETB.`,
          code: "AMOUNT_MISMATCH",
          expected: expectedTotal,
          received: verified.amount,
        },
        { status: 400 }
      );
    }

    // ── Step 7: Timestamp / freshness check ─────────────────────────────────
    const nowMs = Date.now();
    const windowMs = (Number(process.env.PAYMENT_TIME_WINDOW_MINUTES) || 30) * 60_000;
    const skewMs = (Number(process.env.PAYMENT_CLOCK_SKEW_SECONDS) || 300) * 1_000;
    const isTelebirr = bank === "telebirr";

    let freshness: PaymentFreshness | null = null;
    let paymentTime: number | null = null;

    if (verified.transactionDate) {
      const rawValue = verified.transactionDate.toISOString();
      if (isTelebirr) {
        const correction = normalizeTelebirrTimestamp(rawValue, {
          assumedOffset: "+03:00",
          nowMs,
          windowMs,
          skewMs,
        });
        if (correction) {
          paymentTime = correction.epochMs;
          freshness = classifyPaymentTime(paymentTime, nowMs, windowMs, skewMs);
        }
      } else {
        paymentTime = parseGatewayTimestamp(rawValue, { assumedOffset: "+03:00" });
        freshness =
          paymentTime === null ? null : classifyPaymentTime(paymentTime, nowMs, windowMs, skewMs);
      }
    }

    const lockExpired =
      locked.lock_expires_at !== null && locked.lock_expires_at.getTime() < nowMs;

    const resolution = resolvePaymentStatus({
      wasPending,
      amountMatches: true,
      freshness,
      lockExpired,
    });

    // ── Step 8: Update payment_transactions ─────────────────────────────────
    await client.query(
      `UPDATE payment_transactions
       SET status = $1,
           provider_reference = $2,
           gateway = $3,
           amount_etb = $4,
           paid_at = $5,
           webhook_verified_at = NOW()
       WHERE payment_id = $6`,
      [
        resolution.status,
        transactionNumber,
        `CHECK_ET_${bank.toUpperCase()}`,
        verified.amount,
        paymentTime === null ? null : new Date(paymentTime),
        existing.payment_id,
      ]
    );

    // ── Step 9: Confirm booking or route to review ──────────────────────────
    if (resolution.status === "CONFIRMED") {
      if (wasPending) {
        await client.query(
          `UPDATE bookings
           SET status = 'PAID', updated_at = NOW()
           WHERE booking_id = $1`,
          [bookingId]
        );

        await client.query(
          `UPDATE trip_schedules
           SET status = CASE WHEN remaining_seats = 0 THEN 'FULL' ELSE status END,
               updated_at = NOW()
           WHERE trip_id = $1`,
          [locked.trip_id]
        );
      }

      await client.query("COMMIT");

      return NextResponse.json({
        verified: true,
        bookingId,
        status: "PAID",
        paymentStatus: resolution.status,
        amount: verified.amount,
        currency: verified.currency,
        transactionId: verified.transactionId,
        transactionDate: verified.transactionDate?.toISOString() ?? null,
        payerName: verified.payerName,
        receiverName: verified.receiverName,
        bank: verified.bank,
      });
    }

    // Not confirmed — late or anomaly. Cancel and release seats.
    const reason =
      resolution.status === "AMOUNT_MISMATCH"
        ? "FARE_DIFFERENCE"
        : locked.status === "CANCELLED"
          ? "TRIP_CANCELLED"
          : "LATE_PAYMENT";

    if (wasPending) {
      await client.query(
        `UPDATE bookings SET status = 'CANCELLED', updated_at = NOW() WHERE booking_id = $1`,
        [bookingId]
      );
      await client.query(
        `UPDATE trip_schedules
         SET remaining_seats = remaining_seats + $1, updated_at = NOW()
         WHERE trip_id = $2`,
        [locked.ticket_quantity, locked.trip_id]
      );
    }

    await client.query(
      `INSERT INTO refunds (payment_id, booking_id, amount_etb, reason)
       SELECT pt.payment_id, b.booking_id, b.total_etb, $2
       FROM bookings b
       JOIN payment_transactions pt ON pt.booking_id = b.booking_id
       WHERE b.booking_id = $1
         AND pt.payment_id = $3
         AND NOT EXISTS (
           SELECT 1 FROM refunds r WHERE r.booking_id = b.booking_id AND r.reason = $2
         )`,
      [bookingId, reason, existing.payment_id]
    );

    await client.query("COMMIT");

    return NextResponse.json({
      verified: false,
      bookingId,
      status: locked.status,
      paymentStatus: resolution.status,
      reason,
      amount: verified.amount,
      expected: expectedTotal,
    });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Check.et verify: rollback failed.", rollbackError);
    }
    console.error("Check.et verify: DB error.", error);
    return NextResponse.json(
      {
        error: "Something went wrong on our side. Your booking is safe — please try again.",
        code: "INTERNAL_ERROR",
      },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}
