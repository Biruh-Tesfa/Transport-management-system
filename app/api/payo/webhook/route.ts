import { NextResponse } from "next/server";
import { verifyPayoWebhook } from "@/lib/server/payo";
import { getPostgresPool } from "@/lib/server/db";
import {
  EAST_AFRICA_OFFSET,
  classifyPaymentTime,
  normalizeTelebirrTimestamp,
  parseGatewayTimestamp,
  resolvePaymentStatus,
} from "@/lib/server/time";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractRecord(value: unknown): Record<string, unknown> | null {
  if (isRecord(value)) return value;
  if (typeof value !== "string") return null;
  try {
    const parsed = JSON.parse(value);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function firstTimestampField(
  source: Record<string, unknown> | null,
  keys: string[]
): { value: unknown; field: string | null } {
  if (!source) return { value: null, field: null };
  for (const key of keys) {
    const value = source[key];
    if (value !== undefined && value !== null && value !== "") {
      return { value, field: key };
    }
  }
  return { value: null, field: null };
}

function firstString(
  source: Record<string, unknown> | null,
  keys: string[]
): string | null {
  if (!source) return null;
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return null;
}

type BookingRow = {
  booking_id: string;
  trip_id: string;
  ticket_quantity: number;
  total_etb: string;
  status: string;
  lock_expires_at: Date | null;
};

export async function POST(request: Request) {
  // Read raw body before parsing — HMAC must be verified over the exact bytes Payo signed.
  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ error: "Could not read request body." }, { status: 400 });
  }

  // Verify signature first. Reject immediately if invalid.
  const signatureHeader = request.headers.get("x-pygate-signature");
  if (!verifyPayoWebhook(rawBody, signatureHeader)) {
    console.warn("Payo webhook: signature verification failed.");
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!isRecord(payload)) {
    return NextResponse.json({ error: "Unexpected payload shape." }, { status: 400 });
  }

  const { orderId, status, amount } = payload;
  const normalizedStatus = typeof status === "string" ? status.toUpperCase() : status;
  const isApprovedStatus =
    normalizedStatus === "APPROVED" ||
    normalizedStatus === "SUCCESS" ||
    normalizedStatus === "COMPLETED" ||
    normalizedStatus === "PAID";
  const isRejectedStatus =
    normalizedStatus === "REJECTED" ||
    normalizedStatus === "DECLINED" ||
    normalizedStatus === "FAILED" ||
    normalizedStatus === "CANCELLED";

  if (!isApprovedStatus && !isRejectedStatus) {
    return NextResponse.json(
      { error: "status must be an approved or rejected value." },
      { status: 400 }
    );
  }

  const metadata = isRecord(payload.metadata) ? payload.metadata : null;
  const payloadBookingId =
    (typeof payload.bookingId === "string" ? payload.bookingId : null) ??
    (metadata && typeof metadata.bookingId === "string" ? metadata.bookingId : null);

  if ((typeof orderId !== "string" || !orderId.trim()) && !payloadBookingId) {
    return NextResponse.json({ error: "orderId or bookingId is required." }, { status: 400 });
  }
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) {
    return NextResponse.json({ error: "Invalid amount." }, { status: 400 });
  }

  const extracted = extractRecord(payload.extractedData);
  const paymentDateFromExtracted = firstTimestampField(extracted, [
    "paymentDate",
    "payment_date",
    "payment Date",
    "Payment Date",
    "transactionDate",
    "transaction_date",
    "transaction Date",
    "paidAt",
    "paid_at",
    "paid At",
    "approvedAt",
    "approved_at",
    "approved At",
  ]);
  const paymentDateFromPayload = firstTimestampField(payload, [
    "paymentDate",
    "payment_date",
    "payment Date",
    "Payment Date",
    "transactionDate",
    "transaction_date",
    "transaction Date",
    "timestamp",
    "eventTime",
    "event_time",
  ]);
  const paymentDateField =
    paymentDateFromExtracted.field !== null
      ? paymentDateFromExtracted
      : paymentDateFromPayload;
  const paymentDateValue = paymentDateField.value;

  const provider =
    firstString(extracted, [
      "provider",
      "paymentMode",
      "payment mode",
      "method",
      "paymentMethod",
    ]) ??
    firstString(payload, [
      "provider",
      "paymentMode",
      "payment mode",
      "method",
      "paymentMethod",
    ]) ??
    "";
  const isTelebirr = /telebirr/i.test(provider);
  const transactionRef =
    firstString(extracted, [
      "transactionRef",
      "transaction_ref",
      "reference Id",
      "referenceId",
      "transaction_id",
    ]) ??
    firstString(payload, [
      "transactionRef",
      "transaction_ref",
      "reference Id",
      "referenceId",
      "transaction_id",
    ]);

  // Gateway/receipt timestamps without a zone are EAT by default. A UTC API
  // that omits the zone can be opted out with TIMESTAMP_ASSUMED_OFFSET=Z.
  const assumedOffset = process.env.TIMESTAMP_ASSUMED_OFFSET?.trim() || EAST_AFRICA_OFFSET;
  const windowMs =
    (Number(process.env.PAYMENT_TIME_WINDOW_MINUTES) || 30) * 60_000;
  const skewMs =
    (Number(process.env.PAYMENT_CLOCK_SKEW_SECONDS) || 300) * 1_000;
  const nowMs = Date.now();
  const telebirrCorrection = isTelebirr
    ? normalizeTelebirrTimestamp(paymentDateValue, {
        assumedOffset,
        nowMs,
        windowMs,
        skewMs,
      })
    : null;
  const paymentTime =
    telebirrCorrection?.epochMs ??
    parseGatewayTimestamp(paymentDateValue, { assumedOffset });
  const freshness =
    paymentTime === null ? null : classifyPaymentTime(paymentTime, nowMs, windowMs, skewMs);

  const db = getPostgresPool();
  const client = await db.connect();

  try {
    await client.query("BEGIN");

    // ── Idempotency: skip if we already processed this payment ─────────────────
    type PaymentRow = {
      payment_id: string;
      booking_id: string;
      status: string;
      payo_order_id: string | null;
    };

    let existing: PaymentRow | null = null;
    if (orderId) {
      const byOrder = await client.query<PaymentRow>(
        `SELECT payment_id, booking_id, status, payo_order_id
         FROM payment_transactions
         WHERE payo_order_id = $1
         FOR UPDATE`,
        [orderId]
      );
      if ((byOrder.rowCount ?? 0) > 0) existing = byOrder.rows[0];
    }
    if (!existing && payloadBookingId) {
      const byBooking = await client.query<PaymentRow>(
        `SELECT payment_id, booking_id, status, payo_order_id
         FROM payment_transactions
         WHERE booking_id = $1
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [payloadBookingId]
      );
      if ((byBooking.rowCount ?? 0) > 0) existing = byBooking.rows[0];
    }
    if (!existing) {
      await client.query("ROLLBACK");
      console.error("Payo webhook: payment transaction not found.", {
        orderId: orderId || null,
        payloadBookingId: payloadBookingId || null,
        amount,
        status,
      });
      return NextResponse.json({ received: true, orderId: orderId || null });
    }
    if (orderId && existing.payo_order_id && existing.payo_order_id !== orderId) {
      await client.query("ROLLBACK");
      console.error("Payo webhook: order/booking mismatch.", {
        orderId,
        bookingId: existing.booking_id,
        payoOrderId: existing.payo_order_id,
      });
      return NextResponse.json({
        received: true,
        orderId,
        bookingId: existing.booking_id,
        mismatch: true,
      });
    }

    const bookingId = existing.booking_id;
    if (existing.status !== "INITIATED") {
      await client.query("ROLLBACK");
      console.log("Payo webhook: duplicate event ignored.", {
        orderId: orderId || null,
        bookingId,
      });
      return NextResponse.json({ received: true, orderId: orderId || null, bookingId });
    }

    // ── Fetch the booking row (lock it) ──────────────────────────────────────
    const bookingResult = await client.query<BookingRow>(
      `SELECT booking_id, trip_id, ticket_quantity, total_etb, status, lock_expires_at
       FROM bookings
       WHERE booking_id = $1
       FOR UPDATE`,
      [bookingId]
    );

    if (bookingResult.rowCount === 0) {
      await client.query("ROLLBACK");
      console.error("Payo webhook: booking not found.", { orderId: orderId || null, bookingId });
      // Still return 200 — Payo doesn't need to retry if the booking is gone.
      return NextResponse.json({ received: true, orderId: orderId || null, bookingId });
    }

    const booking = bookingResult.rows[0];
    const wasPending = booking.status === "PENDING_PAYMENT";
    const usedBookingFallback = !orderId && Boolean(payloadBookingId);

    if (isApprovedStatus) {
      const expectedTotal = Number(booking.total_etb);
      const feeTolerance = Math.max(1, expectedTotal * 0.01);
      const amountMatches = amount >= expectedTotal && amount - expectedTotal <= feeTolerance;
      const lockExpired =
        booking.lock_expires_at !== null && booking.lock_expires_at.getTime() < nowMs;
      const resolution = resolvePaymentStatus({
        wasPending,
        amountMatches,
        freshness,
        lockExpired,
      });
      const paymentStatus = resolution.status;

      console.info("Payo webhook: approved payment evaluated.", {
        orderId: orderId || null,
        payloadBookingId: payloadBookingId || null,
        usedBookingFallback,
        paymentId: existing.payment_id,
        bookingId,
        bookingStatus: booking.status,
        expectedTotal,
        received: amount,
        amountMatches,
        paymentStatus,
        status: normalizedStatus,
        isLate: resolution.isLate,
        isFutureAnomaly: resolution.isFutureAnomaly,
        hasTransactionRef: Boolean(transactionRef),
        timestampField: paymentDateField.field,
        provider: provider || null,
        isTelebirr,
        assumedOffset,
        windowMs,
        clockSkewMs: skewMs,
        rawPaymentDate:
          typeof paymentDateValue === "string" ? paymentDateValue : (paymentDateValue ?? null),
        paymentTimeUtc: paymentTime === null ? null : new Date(paymentTime).toISOString(),
        telebirrCorrection: telebirrCorrection?.corrected
          ? {
              from: new Date(telebirrCorrection.originalEpochMs).toISOString(),
              to: new Date(telebirrCorrection.epochMs).toISOString(),
            }
          : null,
        ageMs: freshness?.ageMs ?? null,
        isStale: freshness?.isStale ?? null,
        isFuture: freshness?.isFuture ?? null,
      });

      // Update the payment_transactions row. `paid_at` is the normalized UTC
      // payment instant, while webhook_verified_at is when we processed it.
      await client.query(
        `UPDATE payment_transactions
         SET status = $1,
             provider_reference = $2,
             paid_at = $3,
             webhook_verified_at = NOW()
         WHERE payment_id = $4`,
        [
          paymentStatus,
          transactionRef,
          paymentTime === null ? null : new Date(paymentTime),
          existing.payment_id,
        ]
      );

      if (paymentStatus !== "CONFIRMED") {
        // Don't make a mismatched/late payment boardable; restore seats only if they were still reserved.
        const reason =
          paymentStatus === "AMOUNT_MISMATCH"
            ? "FARE_DIFFERENCE"
            : booking.status === "CANCELLED"
              ? "TRIP_CANCELLED"
              : "LATE_PAYMENT";
        console.warn("Payo webhook: approved payment needs review.", {
          orderId: orderId || null,
          bookingId,
          expected: expectedTotal,
          received: amount,
          paymentStatus,
          wasPending,
        });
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
      } else {
        // Amount matches and payment is on time — confirm the booking.
        if (wasPending) {
          await client.query(
            `UPDATE bookings
             SET status = 'PAID', updated_at = NOW()
             WHERE booking_id = $1`,
            [bookingId]
          );

          // If remaining_seats just hit 0, mark the trip FULL.
          await client.query(
            `UPDATE trip_schedules
             SET status = CASE WHEN remaining_seats = 0 THEN 'FULL' ELSE status END,
                 updated_at = NOW()
             WHERE trip_id = $1`,
            [booking.trip_id]
          );
        }

        console.log("Payo webhook: booking confirmed.", {
          orderId: orderId || null,
          bookingId,
          wasPending,
        });
      }
    } else {
      // REJECTED — cancel the booking and restore seats (only if still pending).
      await client.query(
        `UPDATE payment_transactions
         SET status = 'FAILED', webhook_verified_at = NOW()
         WHERE payment_id = $1`,
        [existing.payment_id]
      );
      if (wasPending) {
        await client.query(
          `UPDATE bookings
           SET status = 'CANCELLED', updated_at = NOW()
           WHERE booking_id = $1`,
          [bookingId]
        );
        await client.query(
          `UPDATE trip_schedules
           SET remaining_seats = remaining_seats + $1, updated_at = NOW()
           WHERE trip_id = $2`,
          [booking.ticket_quantity, booking.trip_id]
        );
      }

      console.log("Payo webhook: payment rejected, booking cancelled.", {
        orderId: orderId || null,
        bookingId,
        wasPending,
      });
    }

    await client.query("COMMIT");

    // Always 200 — Payo retries on any non-2xx.
    return NextResponse.json({ received: true, orderId: orderId || null, bookingId });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Payo webhook: DB error.", error);
    // Return 500 so Payo retries — the transaction was rolled back so no partial state.
    return NextResponse.json({ error: "Internal error." }, { status: 500 });
  } finally {
    client.release();
  }
}
