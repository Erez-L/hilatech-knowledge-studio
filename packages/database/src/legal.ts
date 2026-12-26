import { and, eq } from "drizzle-orm";
import type { Executor } from "./client.ts";
import { legalAcceptances, type Locale } from "./schema.ts";

export type LegalAcceptance = {
  userId: string;
  version: string;
  documentHash: string;
  locale: Locale;
  source: "sign_up" | "invitation" | "sign_in";
  /** When the box was ticked. A sign-up is confirmed later, from the email. */
  acceptedAt?: Date;
};

/** Records who accepted which version and when. Accepting the same version again changes nothing. */
export async function recordLegalAcceptance(db: Executor, input: LegalAcceptance): Promise<void> {
  await db.insert(legalAcceptances).values(input).onConflictDoNothing();
}

export async function hasAcceptedLegal(db: Executor, userId: string, version: string): Promise<boolean> {
  const rows = await db
    .select({ id: legalAcceptances.id })
    .from(legalAcceptances)
    .where(and(eq(legalAcceptances.userId, userId), eq(legalAcceptances.version, version)))
    .limit(1);
  return rows.length > 0;
}
