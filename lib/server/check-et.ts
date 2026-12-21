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
  constructor(message: string, public readonly statusCode?: number) {
    super(message);
    this.name = "CheckEtError";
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
  input: CheckEtVerifyInput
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
  // well over 15s; CBE and the other banks return in a couple of seconds.
  const timeout = setTimeout(() => controller.abort(), 45_000);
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
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "Check.et verify request timed out."
        : "Could not reach Check.et to verify the transaction.";
    throw new CheckEtError(message);
  } finally {
    clearTimeout(timeout);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new CheckEtError("Check.et returned a non-JSON response.", response.status);
  }

  if (!response.ok) {
    throw new CheckEtError(
      `Check.et rejected the verification request.${payload && typeof payload === "object" && "message" in payload && typeof (payload as Record<string, unknown>).message === "string" ? ` ${(payload as Record<string, unknown>).message}` : ""}`,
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
    throw new CheckEtError(
      `Check.et could not confirm the payment.${payload.message ? ` ${payload.message}` : ""}`,
      response.status
    );
  }

  if (!payload.exists) {
    throw new CheckEtError("Check.et: transaction not found in bank records.");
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
