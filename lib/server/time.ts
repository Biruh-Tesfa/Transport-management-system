export const EAST_AFRICA_OFFSET = "+03:00";

export type EpochUnit = "ms" | "s" | "us" | "ns";

export type TimestampParseOptions = {
  /**
   * Offset applied when a gateway or receipt string has no explicit zone.
   * Defaults to EAT (+03:00). Set it to "Z" for UTC APIs that omit offsets.
   */
  assumedOffset?: string;
  /** Explicit epoch unit for numeric input. Auto-detected by magnitude when omitted. */
  epochUnit?: EpochUnit;
};

const EXPLICIT_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i;
const TRAILING_ZONE_NAME = /\s?(EAT|CAT|UTC|GMT)$/i;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_NO_ZONE =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?$/;
const EPOCH_STRING = /^\d{10,19}$/;
const COMPACT_DATETIME = /^\d{8}[T ]?\d{6}$/;
const COMPACT_DATE = /^\d{8}$/;

function autoEpochUnit(value: number): EpochUnit {
  const magnitude = Math.abs(value);
  if (magnitude >= 1e17) return "ns";
  if (magnitude >= 1e15) return "us";
  if (magnitude >= 1e12) return "ms";
  return "s";
}

function toEpochMs(value: number, unit?: EpochUnit): number | null {
  if (!Number.isFinite(value)) return null;
  const resolvedUnit = unit ?? autoEpochUnit(value);
  const multiplier =
    resolvedUnit === "ms"
      ? 1
      : resolvedUnit === "s"
        ? 1_000
        : resolvedUnit === "us"
          ? 0.001
          : 0.000001;
  const epochMs = value * multiplier;
  return Number.isFinite(epochMs) ? epochMs : null;
}

function withExplicitZone(value: string): string | null {
  const upper = value.toUpperCase();
  if (upper.endsWith("Z")) return `${value.slice(0, -1)}Z`;

  const named = TRAILING_ZONE_NAME.exec(value);
  if (named) {
    const zone = named[1].toUpperCase();
    if (zone === "UTC" || zone === "GMT") return `${value.slice(0, named.index)}Z`;
    if (zone === "EAT") return `${value.slice(0, named.index)}${EAST_AFRICA_OFFSET}`;
    if (zone === "CAT") return `${value.slice(0, named.index)}+02:00`;
    return null;
  }

  if (EXPLICIT_OFFSET.test(value)) {
    return value.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  }

  return null;
}

/**
 * Parses timestamps from payment gateways and bank receipts into Unix epoch
 * milliseconds, normalizing every input to an absolute UTC instant.
 *
 * Rules:
 * - Numeric input (or a 10-19 digit string) is treated as a Unix epoch value
 *   and the unit is inferred from its magnitude unless `epochUnit` is set.
 * - Values with an explicit zone (Z, UTC/GMT, EAT/CAT, +hh:mm, +hhmm) are used
 *   as-is. An explicit zone is never overwritten.
 * - Values without a zone are interpreted with `assumedOffset` (default EAT).
 * - Anything else returns null instead of falling back to `Date.parse`, which
 *   would interpret a zone-less string using the server's local timezone.
 */
export function parseGatewayTimestamp(
  value: unknown,
  options: TimestampParseOptions = {}
): number | null {
  const assumedOffset = options.assumedOffset ?? EAST_AFRICA_OFFSET;

  if (value === null || value === undefined) return null;

  if (typeof value === "number") {
    return toEpochMs(value, options.epochUnit);
  }

  if (typeof value !== "string") return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  // ISO 8601 permits a space instead of "T"; normalize it so the rest of the
  // parser can use one format. This keeps explicit offsets attached correctly.
  const normalizedSpace = /^\d{4}-\d{2}-\d{2} /.test(trimmed)
    ? trimmed.replace(" ", "T")
    : trimmed;

  if (COMPACT_DATETIME.test(normalizedSpace)) {
    const compact = normalizedSpace.includes(" ")
      ? normalizedSpace.replace(" ", "T")
      : normalizedSpace;
    const parsed = Date.parse(
      `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}T${compact.slice(8, 10)}:${compact.slice(10, 12)}:${compact.slice(12, 14)}${assumedOffset}`
    );
    return Number.isFinite(parsed) ? parsed : null;
  }

  if (EPOCH_STRING.test(normalizedSpace)) {
    const unit =
      options.epochUnit ??
      (normalizedSpace.length >= 17
        ? "ns"
        : normalizedSpace.length >= 16
          ? "us"
          : normalizedSpace.length >= 13
            ? "ms"
            : "s");
    return toEpochMs(Number(normalizedSpace), unit);
  }

  if (COMPACT_DATE.test(normalizedSpace)) {
    const parsed = Date.parse(`${normalizedSpace.slice(0, 4)}-${normalizedSpace.slice(4, 6)}-${normalizedSpace.slice(6, 8)}T00:00:00${assumedOffset}`);
    return Number.isFinite(parsed) ? parsed : null;
  }

  const withZone = withExplicitZone(normalizedSpace);
  if (withZone !== null) {
    const parsed = Date.parse(withZone);
    return Number.isFinite(parsed) ? parsed : null;
  }

  if (DATE_ONLY.test(normalizedSpace)) {
    const parsed = Date.parse(`${normalizedSpace}T00:00:00${assumedOffset}`);
    return Number.isFinite(parsed) ? parsed : null;
  }

  if (DATE_TIME_NO_ZONE.test(normalizedSpace)) {
    const parsed = Date.parse(`${normalizedSpace}${assumedOffset}`);
    return Number.isFinite(parsed) ? parsed : null;
  }

  // Zone-less or non-ISO formats are not guessed. Returning null lets the
  // caller fall back to the booking lock instead of silently trusting a local-time parse.
  return null;
}

const TELEBIRR_OFFSET_MS = 3 * 60 * 60 * 1000;

export type TelebirrTimestampResult = {
  epochMs: number;
  corrected: boolean;
  originalEpochMs: number;
};

/**
 * Telebirr's receipt extractor has emitted East Africa Time (UTC+3) wall-clock
 * values with a "Z" suffix, e.g. 13:49:51Z for 13:49:51 EAT (= 10:49:51Z).
 *
 * Only correct a value that is more than skewMs in the future AND whose value
 * minus three hours lands inside the freshness window. A genuine UTC timestamp
 * that is already fresh is never shifted, so this cannot mask a normal UTC
 * payment or turn an old payment into a fresh one.
 */
export function normalizeTelebirrTimestamp(
  value: unknown,
  options: TimestampParseOptions & {
    nowMs?: number;
    windowMs: number;
    skewMs: number;
  }
): TelebirrTimestampResult | null {
  const parsed = parseGatewayTimestamp(value, options);
  if (parsed === null) return null;

  const now = options.nowMs ?? Date.now();
  const shifted = parsed - TELEBIRR_OFFSET_MS;
  const isFuture = parsed > now + options.skewMs;
  const shiftedIsFresh =
    shifted >= now - options.windowMs && shifted <= now + options.skewMs;

  if (isFuture && shiftedIsFresh) {
    return { epochMs: shifted, corrected: true, originalEpochMs: parsed };
  }

  return { epochMs: parsed, corrected: false, originalEpochMs: parsed };
}

export type PaymentFreshness = {
  epochMs: number;
  nowMs: number;
  ageMs: number;
  /** True when the payment time is more than skewMs in the future. */
  isFuture: boolean;
  /** True when the payment time is older than windowMs. */
  isStale: boolean;
  /** True when the payment time is inside the freshness window and skew tolerance. */
  isUsable: boolean;
};

/**
 * Compares a gateway payment time with the server clock using epoch milliseconds.
 * The window is the maximum acceptable age; skew allows a small amount of clock
 * drift in both directions. A payment far in the future is treated as a
 * timezone/parser anomaly, not as a valid fresh payment.
 */
export function classifyPaymentTime(
  paymentEpochMs: number,
  nowEpochMs: number,
  windowMs: number,
  skewMs: number
): PaymentFreshness {
  const ageMs = nowEpochMs - paymentEpochMs;
  const isFuture = ageMs < -skewMs;
  const isStale = ageMs > windowMs;
  return {
    epochMs: paymentEpochMs,
    nowMs: nowEpochMs,
    ageMs,
    isFuture,
    isStale,
    isUsable: !isFuture && !isStale,
  };
}

export type PaymentResolutionInput = {
  wasPending: boolean;
  amountMatches: boolean;
  freshness: PaymentFreshness | null;
  lockExpired: boolean;
};

export type PaymentResolution = {
  status: "CONFIRMED" | "LATE_CONFIRMED" | "AMOUNT_MISMATCH";
  isLate: boolean;
  isFutureAnomaly: boolean;
};

/**
 * Decides whether an APPROVED webhook confirms a booking.
 *
 * A payment that is older than the freshness window, or more than the clock
 * skew in the future, is not confirmed: it is routed to refund review. When no
 * timestamp is present, the booking lock is the fallback. Reference/amount
 * checks remain the primary identity check; this only applies freshness.
 */
export function resolvePaymentStatus({
  wasPending,
  amountMatches,
  freshness,
  lockExpired,
}: PaymentResolutionInput): PaymentResolution {
  const isLate = freshness ? freshness.isStale : lockExpired;
  const isFutureAnomaly = freshness?.isFuture ?? false;

  if (!wasPending) return { status: "LATE_CONFIRMED", isLate, isFutureAnomaly };
  if (!amountMatches) return { status: "AMOUNT_MISMATCH", isLate, isFutureAnomaly };
  if (isLate || isFutureAnomaly) return { status: "LATE_CONFIRMED", isLate, isFutureAnomaly };
  return { status: "CONFIRMED", isLate, isFutureAnomaly };
}