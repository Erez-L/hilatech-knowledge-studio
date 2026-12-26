import { purgeExpired } from "@hilatech-ks/database";
import { log } from "@hilatech-ks/shared";
import type { Services } from "./services.ts";

const DAY_MS = 24 * 60 * 60_000;

/** Deletes expired records once a day, and once when the worker starts. Safe with several workers. */
export function startRetention(services: Pick<Services, "db">, intervalMs = DAY_MS) {
  const run = async () => {
    try {
      const result = await purgeExpired(services.db);
      if (Object.values(result).some((count) => count > 0)) log("info", "retention.deleted", result);
    } catch (error) {
      log("error", "retention.failed", { name: (error as Error).name });
    }
  };
  const timer = setInterval(() => void run(), intervalMs);
  timer.unref();
  void run();
  return () => clearInterval(timer);
}
