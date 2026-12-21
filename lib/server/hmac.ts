import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyHmacSha256(
  rawBody: string,
  signatureHeader: string | null,
  secret: string
): boolean {
  if (!secret) throw new Error("HMAC secret is not configured.");
  if (!signatureHeader) return false;

  const match = /^sha256=([0-9a-f]{64})$/i.exec(signatureHeader);
  if (!match) return false;

  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const received = Buffer.from(match[1], "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}