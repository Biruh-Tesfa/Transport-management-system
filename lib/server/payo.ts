import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

const PAYO_CHECKOUT_ORIGIN = "https://checkout.payment.et";

type PayoOrderInput = {
  amount: number;
  description: string;
  callbackUrl: string;
};

type PayoOrder = {
  orderId: string;
  paymentUrl: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class PayoOrderError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number
  ) {
    super(message);
    this.name = "PayoOrderError";
  }
}

export async function createPayoOrder(input: PayoOrderInput): Promise<PayoOrder> {
  const apiKey = process.env.PAYO_API_KEY;
  if (!apiKey) {
    throw new PayoOrderError("PAYO_API_KEY is not configured.");
  }
  const configuredOrderUrl = process.env.PAYO_API_URL?.trim();
  if (!configuredOrderUrl) {
    throw new PayoOrderError("PAYO_API_URL is not configured.");
  }

  let orderUrl: URL;
  try {
    orderUrl = new URL(configuredOrderUrl);
  } catch {
    throw new PayoOrderError("PAYO_API_URL must be a valid HTTPS URL.");
  }
  if (orderUrl.protocol !== "https:") {
    throw new PayoOrderError("PAYO_API_URL must be a valid HTTPS URL.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  let response: Response;
  try {
    response = await fetch(orderUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
      },
      body: JSON.stringify({
        amount: input.amount,
        description: input.description,
        callbackUrl: input.callbackUrl,
      }),
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "Payo order request timed out."
        : "Could not reach Payo to create the order.";
    throw new PayoOrderError(message);
  } finally {
    clearTimeout(timeout);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new PayoOrderError("Payo returned a non-JSON response.", response.status);
  }

  if (!response.ok) {
    throw new PayoOrderError("Payo rejected the order request.", response.status);
  }
  if (
    !isRecord(payload) ||
    typeof payload.orderId !== "string" ||
    !payload.orderId.trim() ||
    typeof payload.paymentUrl !== "string"
  ) {
    throw new PayoOrderError("Payo response is missing its order ID or payment URL.");
  }

  let paymentUrl: URL;
  try {
    paymentUrl = new URL(payload.paymentUrl);
  } catch {
    throw new PayoOrderError("Payo returned an invalid payment URL.");
  }
  if (
    paymentUrl.origin !== PAYO_CHECKOUT_ORIGIN ||
    !paymentUrl.pathname.startsWith("/pay/")
  ) {
    throw new PayoOrderError("Payo returned an unexpected payment URL.");
  }

  return { orderId: payload.orderId, paymentUrl: paymentUrl.toString() };
}

export function verifyPayoWebhook(rawBody: string, signatureHeader: string | null) {
  const apiKey = process.env.PAYO_API_KEY;
  if (!apiKey) {
    throw new Error("PAYO_API_KEY is not configured.");
  }
  if (!signatureHeader) return false;

  const match = /^sha256=([0-9a-f]{64})$/i.exec(signatureHeader);
  if (!match) return false;

  const expected = createHmac("sha256", apiKey).update(rawBody, "utf8").digest();
  const received = Buffer.from(match[1], "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}
