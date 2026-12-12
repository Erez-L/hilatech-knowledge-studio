import { and, desc, eq, gt, isNull } from "drizzle-orm";
import type { Db } from "./client.ts";
import { invitations, memberships, organizations, type Locale } from "./schema.ts";

export type InvitationRow = typeof invitations.$inferSelect;
export type InvitationRole = "admin" | "member";

const open = () => and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt));

/**
 * Stores an invitation. An earlier open invitation of the same organization to the same address
 * is revoked first, so the newest link is the only one that works.
 */
export async function createInvitation(
  db: Db,
  input: { organizationId: string; email: string; role: InvitationRole; locale: Locale; tokenHash: string; invitedByUserId: string; expiresAt: Date },
): Promise<InvitationRow> {
  const email = input.email.trim().toLowerCase();
  return db.transaction(async (tx) => {
    await tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(and(eq(invitations.organizationId, input.organizationId), eq(invitations.email, email), open()));
    const [row] = await tx.insert(invitations).values({ ...input, email }).returning();
    if (!row) throw new Error("invitation insert returned no row");
    return row;
  });
}

/** Invitations of one organization that were neither accepted nor revoked, newest first. Expired ones are included. */
export async function listOpenInvitations(db: Db, organizationId: string): Promise<InvitationRow[]> {
  return db
    .select()
    .from(invitations)
    .where(and(eq(invitations.organizationId, organizationId), open()))
    .orderBy(desc(invitations.createdAt));
}

/** Returns the revoked invitation, or null when the organization has no such open invitation. */
export async function revokeInvitation(db: Db, organizationId: string, invitationId: string): Promise<InvitationRow | null> {
  const [row] = await db
    .update(invitations)
    .set({ revokedAt: new Date() })
    .where(and(eq(invitations.organizationId, organizationId), eq(invitations.id, invitationId), open()))
    .returning();
  return row ?? null;
}

/** The invitation a link points to, with the organization's name, when it can still be accepted. */
export async function findOpenInvitationByTokenHash(db: Db, tokenHash: string) {
  const [row] = await db
    .select({ invitation: invitations, organizationName: organizations.name })
    .from(invitations)
    .innerJoin(organizations, eq(organizations.id, invitations.organizationId))
    .where(and(eq(invitations.tokenHash, tokenHash), open(), gt(invitations.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
}

/**
 * Makes the user a member with the invited role and closes the invitation, in one transaction
 * with the invitation row locked: a link works once. Returns null when the invitation is no
 * longer open. A person who is already a member keeps their current role.
 */
export async function acceptInvitation(db: Db, invitationId: string, userId: string): Promise<InvitationRow | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(invitations).where(eq(invitations.id, invitationId)).for("update");
    const now = new Date();
    if (!row || row.acceptedAt || row.revokedAt || row.expiresAt <= now) return null;
    await tx.insert(memberships).values({ organizationId: row.organizationId, userId, role: row.role }).onConflictDoNothing();
    await tx.update(invitations).set({ acceptedAt: now, acceptedByUserId: userId }).where(eq(invitations.id, row.id));
    return row;
  });
}
