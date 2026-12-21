import "server-only";
import {
  parseGatewayTimestamp,
} from "@/lib/server/time";

const CHECK_ET_API_BASE = "https://api.check.et/api/v1";

type CheckEtVerifyInput = {
  bank: "telebirr" | "cbe";
  transactionNumber: string;
  accountNumber?: string;
};

export class CheckEtError extends Error {
  readonly duplicate: boolean;
  readonly timedOut: boolean;
  readonly transient: boolean;

  constructor(
    message: string,
    public readonly statusCode?: number,
    options: { duplicate?: boolean; timedOut?: boolean; transient?: boolean } = {}
  ) {
    super(message);
    this.name = "CheckEtError";
    this.duplicate = options.duplicate ?? false;
    this.timedOut = options.timedOut ?? false;
    this.transient = options.transient ?? false;
  }
}

export type VerifiedPayment = {
  transactionId: string;
  amount: number;
  currency: string;
  status: string;
  transactionDate: Date | null;
  payerName: string | null;
  receiverName: string | null;
  bank: string | null;
  isDuplicate: boolean;
};

export async function verifyCheckEtTransaction(
  input: CheckEtVerifyInput,
  options: { timeoutMs?: number } = {}
): Promise<VerifiedPayment> {
  const apiKey = process.env.CHECK_ET_API_KEY;
  if (!apiKey) {
    throw new CheckEtError("CHECK_ET_API_KEY is not configured.");
  }

  let url: URL;
  try {
    url = new URL(`${CHECK_ET_API_BASE}/verify`);
  } catch {
    throw new CheckEtError("Check.et API base URL is invalid.");
  }

  const body: Record<string, unknown> = {
    bank: input.bank,
    transaction_number: input.transactionNumber,
  };
  if (input.accountNumber) {
    body.account_number = input.accountNumber;
  }

  const controller = new AbortController();
  // Telebirr lookups go through Ethio Telecom's receipt service and can take
  // tens of seconds; CBE and the other banks return in a couple of seconds.
  // The caller passes a timeout that fits inside the overall retry budget.
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 45_000);
  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    throw new CheckEtError(
      aborted
        ? "Check.et verify request timed out."
        : "Could not reach Check.et to verify the transaction.",
      undefined,
      { timedOut: aborted, transient: true }
    );
  } finally {
    clearTimeout(timeout);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new CheckEtError("Check.et returned a non-JSON response.", response.status, {
      transient: response.status >= 500,
    });
  }

  if (!response.ok) {
    const message = isRecord(payload) && typeof payload.message === "string" ? payload.message : "";
    const alreadyVerified =
      (isRecord(payload) && payload.duplicate === true) ||
      response.status === 409 ||
      /already\s+(been\s+)?verified/i.test(message);

    if (alreadyVerified) {
      // Check.et has a prior successful verification for this reference — for
      // example, our earlier attempt timed out after Check.et had already
      // processed the payment. Surface it as a recoverable duplicate so the
      // route can confirm the booking instead of failing the passenger.
      throw new CheckEtError(
        message || "This payment was already verified.",
        response.status,
        { duplicate: true }
      );
    }

    // A bank that is briefly unreachable ("could not check", "not answering")
    // says nothing about the payment itself, so the caller retries. Anything
    // the bank answers definitively ("no payment with this reference") is
    // surfaced to the passenger as-is.
    if (isTransientMessage(message) || GATEWAY_TRANSIENT_STATUSES.has(response.status)) {
      throw new CheckEtError(
        message || "Check.et could not check this payment right now.",
        response.status,
        { transient: true }
      );
    }

    throw new CheckEtError(
      message || "Check.et rejected the verification request.",
      response.status
    );
  }

  if (
    !isRecord(payload) ||
    typeof payload.success !== "boolean" ||
    typeof payload.exists !== "boolean" ||
    typeof payload.duplicate !== "boolean"
  ) {
    throw new CheckEtError("Check.et response is missing required fields.");
  }

  const data = payload.data;
  const receipt = isRecord(data) && isRecord(data.receipt) ? data.receipt : null;

  const amount =
    receipt && typeof receipt.amount === "number" ? receipt.amount : null;
  const currency =
    receipt && typeof receipt.currency === "string" ? receipt.currency : "ETB";
  const transactionDate = receipt
    ? parseGatewayTimestamp(receipt.transaction_date, {
        assumedOffset: "+03:00",
      })
    : null;
  const status = receipt && typeof receipt.status === "string" ? receipt.status : "completed";
  const payerName =
    receipt && typeof receipt.payer_name === "string" ? receipt.payer_name : null;
  const receiverName =
    receipt && typeof receipt.receiver_name === "string"
      ? receipt.receiver_name
      : null;
  const bank = isRecord(data) && typeof data.bank === "string" ? data.bank : input.bank;

  if (!payload.success) {
    const message = typeof payload.message === "string" ? payload.message : "";
    if (isTransientMessage(message)) {
      throw new CheckEtError(message, response.status, { transient: true });
    }
    throw new CheckEtError(
      message || "Check.et could not confirm the payment.",
      response.status
    );
  }

  if (!payload.exists) {
    throw new CheckEtError(
      "The bank has no payment with this reference. Please double-check the transaction reference and try again."
    );
  }

  if (amount === null || !Number.isFinite(amount) || amount < 0) {
    throw new CheckEtError("Check.et response is missing a valid amount.");
  }

  return {
    transactionId: input.transactionNumber,
    amount,
    currency,
    status,
    transactionDate: transactionDate === null ? null : new Date(transactionDate),
    payerName,
    receiverName,
    bank,
    isDuplicate: payload.duplicate,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// HTTP statuses that indicate a temporary gateway/bank problem rather than a
// verdict on the payment itself.
const GATEWAY_TRANSIENT_STATUSES = new Set([429, 502, 503, 504]);

// Check.et returns a human-readable message. Some describe a temporary bank
// outage ("could not check", "not answering") that is worth retrying; others
// are definitive ("no payment with this reference") and must not be retried.
// Transient patterns are matched first so a message like "Do not accept or
// refuse it yet" is not mistaken for the definitive "Do not accept it".
const TRANSIENT_MESSAGE_PATTERNS: RegExp[] = [
  /could not check/i,
  /couldn'?t check/i,
  /not answering/i,
  /no answer/i,
  /could not reach/i,
  /couldn'?t reach/i,
  /receipt service/i,
  /wait (a moment|a few|shortly)/i,
  /try again (in a few minutes|later|shortly)/i,
  /a few minutes/i,
  /temporar/i,
  /unavailable/i,
  /is down/i,
  /maintenance/i,
];

function isTransientMessage(message: string): boolean {
  return message.length > 0 && TRANSIENT_MESSAGE_PATTERNS.some((pattern) => pattern.test(message));
}
