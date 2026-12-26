import { and, isNotNull, sql } from "drizzle-orm";
import { withTenant, type Db } from "./client.ts";
import { conversations } from "./schema.ts";
import { getDemoOrganization } from "./tenancy.ts";

export const DEMO_CONVERSATION_DAYS = 30;

export type RetentionResult = { demoConversations: number; contactRequests: number; auditRecords: number; sessionRecords: number };

/**
 * Deletes what is past its time: conversations of the public demo after 30 days without a message, contact requests
 * after 12 months, audit events and ended sessions after 24 months. The last three periods are fixed in the database
 * function `purge_expired_records` (migration 0009). Conversations of accounts are never touched.
 */
export async function purgeExpired(db: Db): Promise<RetentionResult> {
  let demoConversations = 0;
  const demo = await getDemoOrganization(db);
  if (demo) {
    const deleted = await withTenant(db, demo.id, (tx) =>
      tx
        .delete(conversations)
        .where(
          and(
            isNotNull(conversations.demoSessionId),
            sql`coalesce(${conversations.lastMessageAt}, ${conversations.createdAt}) < now() - make_interval(days => ${DEMO_CONVERSATION_DAYS})`,
          ),
        )
        .returning({ id: conversations.id }),
    );
    demoConversations = deleted.length;
  }
  const { rows } = await db.execute<{ contact_requests: string; audit_records: string; session_records: string }>(
    sql`select * from purge_expired_records()`,
  );
  const [row] = rows;
  return {
    demoConversations,
    contactRequests: Number(row?.contact_requests ?? 0),
    auditRecords: Number(row?.audit_records ?? 0),
    sessionRecords: Number(row?.session_records ?? 0),
  };
}
