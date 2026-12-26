import { createHash, timingSafeEqual } from "node:crypto";
import { AppError } from "@hilatech-ks/shared";

export const OPERATOR_KEY_HEADER = "x-operator-key";

/**
 * Admits the operator's key. Only its SHA-256 is configured here, so this server's environment holds
 * nothing that opens the API. No hash configured: the API is switched off and answers like a path that
 * does not exist.
 */
export function assertOperatorKey(presented: string | null, hashes: readonly string[]): void {
  // Not `operator_not_found`: the caller can tell that the whole API is closed.
  if (hashes.length === 0) throw new AppError("not_found");
  const actual = createHash("sha256").update(presented ?? "").digest();
  if (presented && hashes.some((hash) => timingSafeEqual(Buffer.from(hash, "hex"), actual))) return;
  throw new AppError("unauthenticated", "Invalid operator key");
}
