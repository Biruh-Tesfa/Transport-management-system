import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyPaymentTime,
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