import { NextResponse } from "next/server";
import { verifyCheckEtTransaction, VerifiedPayment } from "@/lib/server/check-et";
import {
  normalizeTelebirrTimestamp,
  parseGatewayTimestamp,
  classifyPaymentTime,
  resolvePaymentStatus,
  type PaymentFreshness,
} from "@/lib/server/time";
import { getPostgresPool } from "@/lib/server/db";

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
  const accountNumber =
    typeof body.accountNumber === "string" ? body.accountNumber.trim() : undefined;
  const bookingId =
    typeof body.bookingId === "string" ? body.bookingId.trim() : "";

  if (!bank || !transactionNumber || !bookingId) {
    return NextResponse.json(
      { error: "bank, transactionNumber, and bookingId are required." },
      { status: 400 }
    );
  }

  if (bank === "cbe" && !accountNumber) {
    return NextResponse.json(
      { error: "accountNumber is required for CBE verification." },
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

  // ── Step 1: Verify with Check.et ──────────────────────────────────────────
  let verified: VerifiedPayment;
  try {
    verified = await verifyCheckEtTransaction({
      bank: bank as "telebirr" | "cbe",
      transactionNumber,
      accountNumber,
    });
  } catch (error) {
    if (error instanceof Error) {
      return NextResponse.json(
        { error: error.message, code: "CHECK_ET_ERROR" },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: "Check.et verification failed.", code: "CHECK_ET_ERROR" },
      { status: 500 }
    );
  }

  // ── Step 2: Reject duplicates ─────────────────────────────────────────────
  if (verified.isDuplicate) {
    return NextResponse.json(
      { error: "This transaction reference has already been used.", code: "DUPLICATE_REFERENCE" },
      { status: 409 }
    );
  }

  const db = getPostgresPool();
  const client = await db.connect();

  try {
    await client.query("BEGIN");

    // ── Step 3: Lock the booking and its latest payment ─────────────────────
    const bookingResult = await client.query<BookingRow>(
      `SELECT booking_id, trip_id, ticket_quantity, total_etb, status, lock_expires_at
       FROM bookings
       WHERE booking_id = $1
       FOR UPDATE`,
      [bookingId]
    );

    if (bookingResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Booking not found." }, { status: 404 });
    }

    const booking = bookingResult.rows[0];
    const wasPending = booking.status === "PENDING_PAYMENT";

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

    // ── Step 4: Duplicate reference check at DB level ───────────────────────
    if (existing.provider_reference && existing.provider_reference !== transactionNumber) {
      const byRef = await client.query<PaymentRow>(
        `SELECT payment_id, booking_id, status
         FROM payment_transactions
         WHERE provider_reference = $1
         FOR UPDATE`,
        [transactionNumber]
      );
      if ((byRef.rowCount ?? 0) > 0) {
        await client.query("ROLLBACK");
        return NextResponse.json(
          { error: "This transaction reference has already been used.", code: "DUPLICATE_REFERENCE" },
          { status: 409 }
        );
      }
    }

    // ── Step 5: Receiver account check ──────────────────────────────────────
    if (bank === "cbe") {
      const expectedReceiver = process.env.CHECK_ET_CBE_ACCOUNT?.trim();
      if (expectedReceiver && accountNumber && accountNumber !== expectedReceiver) {
        await client.query("ROLLBACK");
        return NextResponse.json(
          { error: "Receiver account does not match our CBE account.", code: "RECEIVER_MISMATCH" },
          { status: 400 }
        );
      }
    }

    // ── Step 6: Amount check ────────────────────────────────────────────────
    const expectedTotal = Number(booking.total_etb);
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
      booking.lock_expires_at !== null && booking.lock_expires_at.getTime() < nowMs;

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
          [booking.trip_id]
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
        : booking.status === "CANCELLED"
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
        [booking.ticket_quantity, booking.trip_id]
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
      status: booking.status,
      paymentStatus: resolution.status,
      reason,
      amount: verified.amount,
      expected: expectedTotal,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Check.et verify: DB error.", error);
    return NextResponse.json({ error: "Internal error." }, { status: 500 });
  } finally {
    client.release();
  }
}
