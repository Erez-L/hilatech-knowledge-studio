import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { withTenant, type Db, type Executor } from "./client.ts";
import { documents, invitations, memberships, organizations, users, verifications } from "./schema.ts";
import { recordAudit } from "./usage.ts";

/**
 * What happens to an organization when one of its people deletes their account:
 *  - `delete`: nobody else belongs to it, so it goes, with its documents and stored files;
 *  - `leave`: other people stay and one of them is an owner; the documents stay with them;
 *  - `blocked`: other people stay but none of them is an owner. The account cannot be deleted
 *    until ownership is handed over or those people are removed.
 */
export type AccountDeletionOutcome = "delete" | "leave" | "blocked";
export type AccountDeletionEffect = { organizationId: string; organizationName: string; outcome: AccountDeletionOutcome; documentCount: number };

export type AccountDeletionResult =
  | { status: "deleted"; storageKeys: { organizationId: string; key: string }[]; organizationsDeleted: number; organizationsLeft: number }
  | { status: "not_found" | "last_owner" | "not_confirmed" };

/** The address that replaces a deleted person's address on invitations, which are kept as a record. */
export const DELETED_ADDRESS = "deleted@invalid";

function outcomeFor(kind: "standard" | "demo", members: { userId: string; role: string }[], userId: string): AccountDeletionOutcome {
  const others = members.filter((member) => member.userId !== userId);
  if (kind === "demo") return "leave"; // the public demo is never anyone's to delete
  if (others.length === 0) return "delete";
  const self = members.find((member) => member.userId === userId);
  return self?.role === "owner" && !others.some((member) => member.role === "owner") ? "blocked" : "leave";
}

const userOrganizations = (db: Executor, userId: string) =>
  db
    .select({ id: organizations.id, name: organizations.name, kind: organizations.kind })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(organizations.id));

/** What deleting the account would do now, for the person to read before they confirm. */
export async function previewAccountDeletion(db: Db, userId: string): Promise<AccountDeletionEffect[]> {
  const effects: AccountDeletionEffect[] = [];
  for (const organization of await userOrganizations(db, userId)) {
    const members = await db.select().from(memberships).where(eq(memberships.organizationId, organization.id));
    const [row] = await withTenant(db, organization.id, (tx) =>
      tx.select({ n: sql<string>`count(*)` }).from(documents).where(eq(documents.organizationId, organization.id)),
    );
    effects.push({
      organizationId: organization.id,
      organizationName: organization.name,
      outcome: outcomeFor(organization.kind, members, userId),
      documentCount: Number(row?.n ?? 0),
    });
  }
  return effects;
}

/**
 * Deletes a person and everything that is only theirs, in one transaction: all of it or none.
 *
 * The user row and each organization row are locked first. Joining an organization, uploading to
 * it and starting a conversation all reference one of those rows, so none of them can slip in
 * between the check and the deletion. `confirmedOrganizationIds` are the organizations the person
 * was told would be deleted; when another one would be deleted too, nothing happens.
 *
 * Returns the storage keys of the files that belonged to the deleted documents. The caller
 * removes them after the commit, as with a single document.
 */
export async function deleteAccountRows(
  db: Db,
  input: { userId: string; confirmedOrganizationIds: string[]; correlationId: string },
): Promise<AccountDeletionResult> {
  const { userId, correlationId } = input;
  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!user) return { status: "not_found" };

    const own = await tx.select({ id: memberships.organizationId }).from(memberships).where(eq(memberships.userId, userId));
    const locked = own.length
      ? await tx
          .select()
          .from(organizations)
          .where(inArray(organizations.id, own.map((row) => row.id)))
          .orderBy(asc(organizations.id)) // always the same order, so two deletions cannot wait for each other
          .for("update")
      : [];

    const plan: { organizationId: string; outcome: AccountDeletionOutcome }[] = [];
    for (const organization of locked) {
      const members = await tx.select().from(memberships).where(eq(memberships.organizationId, organization.id)).for("update");
      if (!members.some((member) => member.userId === userId)) continue; // removed while we waited
      plan.push({ organizationId: organization.id, outcome: outcomeFor(organization.kind, members, userId) });
    }
    // Every check comes before the first change.
    if (plan.some((entry) => entry.outcome === "blocked")) return { status: "last_owner" };
    const toDelete = plan.filter((entry) => entry.outcome === "delete");
    if (toDelete.some((entry) => !input.confirmedOrganizationIds.includes(entry.organizationId))) return { status: "not_confirmed" };

    const storageKeys: { organizationId: string; key: string }[] = [];
    for (const { organizationId, outcome } of plan) {
      // Row level security shows and accepts one organization's rows at a time.
      await tx.execute(sql`select set_config('app.organization_id', ${organizationId}, true)`);
      if (outcome === "delete") {
        const rows = await tx.select({ key: documents.storageKey }).from(documents).where(eq(documents.organizationId, organizationId));
        storageKeys.push(...rows.map((row) => ({ organizationId, key: row.key })));
      }
      await recordAudit(tx, {
        organizationId,
        actorUserId: userId,
        actorKind: "user",
        action: outcome === "delete" ? "organization.deleted" : "membership.removed",
        targetType: outcome === "delete" ? "organization" : "user",
        targetId: outcome === "delete" ? organizationId : userId,
        outcome: "success",
        metadata: { reason: "account_deleted" },
        correlationId,
      });
      // Cascades to every table of the organization (docs/DATABASE_SCHEMA.md, section 6).
      if (outcome === "delete") await tx.delete(organizations).where(eq(organizations.id, organizationId));
    }

    // Other organizations keep the record that someone was invited, without the address.
    await tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(and(eq(invitations.email, user.email), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)));
    await tx.update(invitations).set({ email: DELETED_ADDRESS }).where(eq(invitations.email, user.email));
    // Unused password reset links carry the user's id.
    await tx.delete(verifications).where(eq(verifications.value, userId));
    // Cascades to sessions, sign-in details, memberships and the person's conversations everywhere.
    await tx.delete(users).where(eq(users.id, userId));
    await recordAudit(tx, {
      organizationId: null,
      actorUserId: userId,
      actorKind: "user",
      action: "account.deleted",
      targetType: "user",
      targetId: userId,
      outcome: "success",
      metadata: { organizationsDeleted: toDelete.length, documentsDeleted: storageKeys.length },
      correlationId,
    });
    return { status: "deleted", storageKeys, organizationsDeleted: toDelete.length, organizationsLeft: plan.length - toDelete.length };
  });
}
