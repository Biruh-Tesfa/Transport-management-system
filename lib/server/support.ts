import "server-only";
import { createHash, randomInt } from "node:crypto";

const LOOKUP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Generates a human-friendly complaint lookup code, e.g. CMP-7Q8F2K4M. */
export function generateLookupCode(): string {
  let suffix = "";
  for (let i = 0; i < 8; i += 1) {
    suffix += LOOKUP_ALPHABET[randomInt(LOOKUP_ALPHABET.length)];
  }
  return `CMP-${suffix}`;
}

/** Hashes a lookup code the same way at create time and at lookup time. */
export function hashLookupCode(code: string): string {
  return createHash("sha256").update(code.trim().toUpperCase()).digest("hex");
}
