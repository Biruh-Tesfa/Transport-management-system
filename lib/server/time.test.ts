import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyHmacSha256 } from "./hmac.ts";
import {
  classifyPaymentTime,
  normalizeTelebirrTimestamp,
  parseGatewayTimestamp,
  resolvePaymentStatus,
} from "./time.ts";

const iso = (value: string) => Date.parse(value);

test("honors explicit UTC instead of forcing EAT", () => {
  // Regression: the previous Telebirr path stripped "Z" and reinterpreted the
  // same wall clock as +03:00, shifting the payment by three hours.
  assert.equal(
    parseGatewayTimestamp("2026-12-21T09:50:41Z"),
    iso("2026-12-21T09:50:41Z")
  );
  assert.equal(
    parseGatewayTimestamp("2026-12-21T09:50:41+03:00"),
    iso("2026-12-21T06:50:41Z")
  );
  assert.equal(
    parseGatewayTimestamp("2026-12-21T09:50:41+0300"),
    iso("2026-12-21T06:50:41Z")
  );
  assert.equal(
    parseGatewayTimestamp("2026-12-21 09:50:41+03:00"),
    iso("2026-12-21T06:50:41Z")
  );
  assert.equal(
    parseGatewayTimestamp("2026-12-21t09:50:41z"),
    iso("2026-12-21T09:50:41Z")
  );
});

test("treats zone-less strings as EAT by default", () => {
  assert.equal(
    parseGatewayTimestamp("2026-12-21T09:50:41"),
    iso("2026-12-21T06:50:41Z")
  );
  assert.equal(
    parseGatewayTimestamp("2026-12-21 09:50:41"),
    iso("2026-12-21T06:50:41Z")
  );
  assert.equal(
    parseGatewayTimestamp("2026-12-21"),
    iso("2026-12-20T21:00:00Z")
  );
  assert.equal(
    parseGatewayTimestamp("20261221"),
    iso("2026-12-20T21:00:00Z")
  );
  assert.equal(
    parseGatewayTimestamp("20261221095041"),
    iso("2026-12-21T06:50:41Z")
  );
});

test("supports a UTC fallback for APIs that omit the offset", () => {
  assert.equal(
    parseGatewayTimestamp("2026-12-21T09:50:41", { assumedOffset: "Z" }),
    iso("2026-12-21T09:50:41Z")
  );
});

test("handles named zones and numeric epochs", () => {
  assert.equal(
    parseGatewayTimestamp("2026-12-21T09:50:41EAT"),
    iso("2026-12-21T06:50:41Z")
  );
  assert.equal(
    parseGatewayTimestamp("2026-12-21T09:50:41 UTC"),
    iso("2026-12-21T09:50:41Z")
  );
  assert.equal(
    parseGatewayTimestamp("2026-12-21T09:50:41CAT"),
    iso("2026-12-21T07:50:41Z")
  );
  assert.equal(
    parseGatewayTimestamp(1_766_332_241_000, { epochUnit: "ms" }),
    1_766_332_241_000
  );
  assert.equal(
    parseGatewayTimestamp("1766332241", { epochUnit: "s" }),
    1_766_332_241_000
  );
  assert.equal(
    parseGatewayTimestamp("1766332241000"),
    1_766_332_241_000
  );
  assert.equal(
    parseGatewayTimestamp("1766332241000000"),
    1_766_332_241_000
  );
  assert.equal(
    parseGatewayTimestamp("1766332241000000000"),
    1_766_332_241_000
  );
});

test("rejects ambiguous or invalid values instead of guessing local time", () => {
  assert.equal(parseGatewayTimestamp("not a date"), null);
  assert.equal(parseGatewayTimestamp(""), null);
  assert.equal(parseGatewayTimestamp(null), null);
  assert.equal(parseGatewayTimestamp(undefined), null);
  assert.equal(parseGatewayTimestamp(true), null);
});

test("classifies freshness against the server clock in epoch milliseconds", () => {
  const now = 1_800_000_000_000;
  const windowMs = 30 * 60_000;
  const skewMs = 5 * 60_000;

  assert.equal(
    classifyPaymentTime(now - 60_000, now, windowMs, skewMs).isUsable,
    true
  );
  assert.equal(
    classifyPaymentTime(now - 31 * 60_000, now, windowMs, skewMs).isStale,
    true
  );
  assert.equal(
    classifyPaymentTime(now + 60_000, now, windowMs, skewMs).isUsable,
    true
  );
  assert.equal(
    classifyPaymentTime(now + 10 * 60_000, now, windowMs, skewMs).isFuture,
    true
  );
  assert.equal(
    classifyPaymentTime(now - 31 * 60_000, now, windowMs, skewMs).isFuture,
    false
  );
});

test("corrects Telebirr EAT wall clock that was mislabeled Z", () => {
  const now = iso("2026-12-21T10:50:00Z");
  const result = normalizeTelebirrTimestamp("2026-12-21T13:49:51.000Z", {
    nowMs: now,
    windowMs: 30 * 60_000,
    skewMs: 5 * 60_000,
  });

  assert.equal(result?.corrected, true);
  assert.equal(result?.epochMs, iso("2026-12-21T10:49:51.000Z"));
  assert.equal(result?.originalEpochMs, iso("2026-12-21T13:49:51.000Z"));
});

test("does not shift a fresh genuine UTC Telebirr timestamp", () => {
  const now = iso("2026-12-21T10:50:00Z");
  const result = normalizeTelebirrTimestamp("2026-12-21T10:49:51.000Z", {
    nowMs: now,
    windowMs: 30 * 60_000,
    skewMs: 5 * 60_000,
  });

  assert.equal(result?.corrected, false);
  assert.equal(result?.epochMs, iso("2026-12-21T10:49:51.000Z"));
});

test("does not shift a correctly offset Telebirr timestamp", () => {
  const now = iso("2026-12-21T10:50:00Z");
  const result = normalizeTelebirrTimestamp("2026-12-21T13:49:51.000+03:00", {
    nowMs: now,
    windowMs: 30 * 60_000,
    skewMs: 5 * 60_000,
  });

  assert.equal(result?.corrected, false);
  assert.equal(result?.epochMs, iso("2026-12-21T10:49:51.000Z"));
});

test("does not shift a Telebirr time that cannot be explained by the EAT offset", () => {
  const now = iso("2026-12-21T10:50:00Z");
  const result = normalizeTelebirrTimestamp("2026-12-21T18:00:00.000Z", {
    nowMs: now,
    windowMs: 30 * 60_000,
    skewMs: 5 * 60_000,
  });

  assert.equal(result?.corrected, false);
});

test("corrected Telebirr time confirms an on-time payment", () => {
  const now = iso("2026-12-21T10:50:00Z");
  const corrected = normalizeTelebirrTimestamp("2026-12-21T13:49:51.000Z", {
    nowMs: now,
    windowMs: 30 * 60_000,
    skewMs: 5 * 60_000,
  });
  const freshness = classifyPaymentTime(
    corrected!.epochMs,
    now,
    30 * 60_000,
    5 * 60_000
  );

  assert.equal(
    resolvePaymentStatus({
      wasPending: true,
      amountMatches: true,
      freshness,
      lockExpired: false,
    }).status,
    "CONFIRMED"
  );
});

test("verifies Pygate HMAC signatures", () => {
  const body = JSON.stringify({ orderId: "test", status: "APPROVED" });
  const secret = "whsec_test";
  const signature = `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;

  assert.equal(verifyHmacSha256(body, signature, secret), true);
  assert.equal(verifyHmacSha256(body, signature, "wrong"), false);
  assert.equal(verifyHmacSha256(body, null, secret), false);
  assert.equal(verifyHmacSha256(body, "sha256=not-a-hash", secret), false);
});

test("resolves payment status with freshness and amount checks", () => {
  const now = 1_800_000_000_000;
  const windowMs = 30 * 60_000;
  const skewMs = 5 * 60_000;
  const fresh = classifyPaymentTime(now - 60_000, now, windowMs, skewMs);
  const stale = classifyPaymentTime(now - 31 * 60_000, now, windowMs, skewMs);
  const future = classifyPaymentTime(now + 10 * 60_000, now, windowMs, skewMs);

  const resolve = (overrides: Partial<Parameters<typeof resolvePaymentStatus>[0]>) =>
    resolvePaymentStatus({
      wasPending: true,
      amountMatches: true,
      freshness: fresh,
      lockExpired: false,
      ...overrides,
    });

  assert.equal(resolve({}).status, "CONFIRMED");
  assert.equal(resolve({ freshness: stale }).status, "LATE_CONFIRMED");
  assert.equal(resolve({ freshness: future }).status, "LATE_CONFIRMED");
  assert.equal(resolve({ amountMatches: false }).status, "AMOUNT_MISMATCH");
  assert.equal(resolve({ wasPending: false }).status, "LATE_CONFIRMED");
  assert.equal(
    resolve({ freshness: null, lockExpired: false }).status,
    "CONFIRMED"
  );
  assert.equal(
    resolve({ freshness: null, lockExpired: true }).status,
    "LATE_CONFIRMED"
  );
});