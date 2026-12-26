import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  acceptInvitation,
  addUserMessage,
  createConversation,
  createDocument,
  createInvitation,
  createOrganizationWithOwner,
  createUser,
  DELETED_ADDRESS,
  ensureDemoOrganization,
  getUser,
  listMemberships,
  previewAccountDeletion,
  recordUsage,
  schema,
  withTenant,
  type Database,
  type TenantContext,
} from "@hilatech-ks/database";
import { appDatabase, OWNER_URL, resetDatabase } from "../../database/test/helpers.ts";
import { deleteAccount, LocalFileStorage, newStorageKey, type ObjectStorage } from "../src/index.ts";

/** Account deletion against real PostgreSQL, as the application role, with files on disk. */

let database: Database;
let root: string;
let storage: LocalFileStorage;

beforeAll(async () => {
  await resetDatabase();
  database = appDatabase();
  root = await mkdtemp(path.join(os.tmpdir(), "hks-account-"));
  storage = new LocalFileStorage(root);
});
afterAll(async () => {
  await database?.close();
  await rm(root, { recursive: true, force: true });
});

type Person = { id: string; email: string };
const person = async (name: string): Promise<Person> => (await createUser(database.db, { email: `${name}-${randomUUID()}@example.test`, name, locale: "en" }))!;
const organization = async (owner: Person, name = "Org"): Promise<TenantContext> => {
  const created = await createOrganizationWithOwner(database.db, { name, slug: `o-${randomUUID()}`, ownerUserId: owner.id });
  return { organizationId: created.organization.id, workspaceId: created.workspace.id };
};
const join = (ctx: TenantContext, user: Person, role: "owner" | "admin" | "member") =>
  database.db.insert(schema.memberships).values({ organizationId: ctx.organizationId, userId: user.id, role });

/** A document with its file, and a conversation with a question, of one person in one organization. */
async function content(ctx: TenantContext, user: Person) {
  const key = newStorageKey(ctx.organizationId);
  await storage.put(key, new TextEncoder().encode("text"));
  return withTenant(database.db, ctx.organizationId, async (tx) => {
    const document = await createDocument(tx, ctx, {
      uploadedByUserId: user.id, title: "Doc", originalFilename: "doc.txt", fileType: "txt", mimeType: "text/plain", sizeBytes: 4, storageKey: key, status: "ready",
    });
    const conversation = await createConversation(tx, ctx, { userId: user.id }, { title: "Question", locale: "en" });
    await addUserMessage(tx, ctx, { conversationId: conversation.id, content: "What?", correlationId: "c" });
    await recordUsage(tx, { organizationId: ctx.organizationId, userId: user.id, kind: "document_embedding", provider: "p", modelId: "m", providerKind: "test_double", correlationId: "c" });
    return { key, documentId: document.id, conversationId: conversation.id };
  });
}

/** Counts rows as a superuser would see them: per organization, because row level security is forced. */
async function count(table: string, column: string, value: string, organizationId?: string): Promise<number> {
  const client = new pg.Client({ connectionString: OWNER_URL });
  await client.connect();
  try {
    await client.query("select set_config('app.organization_id', $1, false)", [organizationId ?? ""]);
    return (await client.query(`select count(*)::int as n from ${table} where ${column} = $1`, [value])).rows[0].n;
  } finally {
    await client.end();
  }
}

const remove = (user: Person, confirmed: string[], over: ObjectStorage = storage) =>
  deleteAccount({ db: database.db, storage: over }, { userId: user.id, confirmedOrganizationIds: confirmed, correlationId: "test" });

describe("account deletion", () => {
  it("deletes the person, their own organization, its rows and its files, and nobody else's", async () => {
    const dana = await person("dana");
    const omer = await person("omer");
    const own = await organization(dana);
    const other = await organization(omer);
    const mine = await content(own, dana);
    const theirs = await content(other, omer);

    expect(await previewAccountDeletion(database.db, dana.id)).toEqual([
      { organizationId: own.organizationId, organizationName: "Org", outcome: "delete", documentCount: 1 },
    ]);
    expect(await remove(dana, [own.organizationId])).toEqual({ status: "deleted", filesLeft: 0 });

    expect(await getUser(database.db, dana.id)).toBeNull();
    expect(await count("organizations", "id", own.organizationId)).toBe(0);
    for (const table of ["workspaces", "documents", "conversations", "messages", "usage_events", "memberships"]) {
      expect(await count(table, "organization_id", own.organizationId, own.organizationId), table).toBe(0);
      expect(await count(table, "organization_id", other.organizationId, other.organizationId), table).toBe(1);
    }
    expect(await storage.exists(mine.key)).toBe(false);
    expect(await storage.exists(theirs.key)).toBe(true);
    expect(await count("audit_events", "actor_user_id", dana.id)).toBe(2); // the organization and the account
  });

  it("leaves a shared organization and its documents to the others, and takes the person's conversations", async () => {
    const owner = await person("owner");
    const guest = await person("guest");
    const shared = await organization(owner);
    await join(shared, guest, "member");
    const uploaded = await content(shared, guest);

    expect((await previewAccountDeletion(database.db, guest.id)).map((e) => e.outcome)).toEqual(["leave"]);
    expect((await remove(guest, [])).status).toBe("deleted");

    expect(await count("conversations", "id", uploaded.conversationId, shared.organizationId)).toBe(0);
    expect(await count("messages", "conversation_id", uploaded.conversationId, shared.organizationId)).toBe(0);
    expect(await storage.exists(uploaded.key)).toBe(true);
    const rows = await withTenant(database.db, shared.organizationId, (tx) => tx.select().from(schema.documents));
    expect(rows.map((row) => [row.id, row.uploadedByUserId])).toEqual([[uploaded.documentId, null]]);
    expect((await listMemberships(database.db, owner.id)).map((m) => m.role)).toEqual(["owner"]);
  });

  it("refuses while the person is the only owner of an organization with other members, and changes nothing", async () => {
    const owner = await person("only-owner");
    const colleague = await person("colleague");
    const alone = await organization(owner, "Alone");
    const shared = await organization(owner, "Shared");
    await join(shared, colleague, "admin");
    const kept = await content(alone, owner);

    expect((await remove(owner, [alone.organizationId, shared.organizationId])).status).toBe("last_owner");
    expect(await getUser(database.db, owner.id)).not.toBeNull();
    expect(await listMemberships(database.db, owner.id)).toHaveLength(2);
    expect(await storage.exists(kept.key)).toBe(true);

    // With a second owner it goes through, and the shared organization stays.
    const second = await person("second");
    await join(shared, second, "owner");
    expect((await remove(owner, [alone.organizationId])).status).toBe("deleted");
    expect(await count("organizations", "id", shared.organizationId)).toBe(1);
    expect(await count("organizations", "id", alone.organizationId)).toBe(0);
  });

  it("does not delete an organization the person was not told about", async () => {
    const user = await person("unaware");
    const own = await organization(user);
    expect((await remove(user, [])).status).toBe("not_confirmed");
    expect((await remove(user, [randomUUID()])).status).toBe("not_confirmed");
    expect(await count("organizations", "id", own.organizationId)).toBe(1);
    expect(await getUser(database.db, user.id)).not.toBeNull();
  });

  it("lets one of two owners who delete at the same moment go, and never leaves members without an owner", async () => {
    const first = await person("first");
    const second = await person("second");
    const member = await person("member");
    const shared = await organization(first);
    await join(shared, second, "owner");
    await join(shared, member, "member");
    const results = await Promise.all([remove(first, []), remove(second, [])]);
    expect(results.map((r) => r.status).sort()).toEqual(["deleted", "last_owner"]);
    const members = await database.db.select().from(schema.memberships);
    expect(members.filter((m) => m.organizationId === shared.organizationId).map((m) => m.role).sort()).toEqual(["member", "owner"]);
  });

  it("removes the address from invitations, closes open ones, and drops unused reset links", async () => {
    const inviter = await person("inviter");
    const guest = await person("invited");
    const host = await organization(inviter);
    const invite = (tokenHash: string) =>
      createInvitation(database.db, {
        organizationId: host.organizationId, email: guest.email, role: "member", locale: "en", tokenHash, invitedByUserId: inviter.id, expiresAt: new Date(Date.now() + 60_000),
      });
    const accepted = await invite("account-accepted");
    await acceptInvitation(database.db, accepted.id, guest.id);
    const open = await invite("account-open");
    await database.db.insert(schema.verifications).values({ identifier: "reset-password:x", value: guest.id, expiresAt: new Date(Date.now() + 60_000) });

    expect((await remove(guest, [])).status).toBe("deleted");
    const rows = (await database.db.select().from(schema.invitations)).filter((row) => row.organizationId === host.organizationId);
    expect(rows.every((row) => row.email === DELETED_ADDRESS)).toBe(true);
    expect(rows.find((row) => row.id === open.id)?.revokedAt).not.toBeNull();
    expect(rows.find((row) => row.id === accepted.id)?.acceptedByUserId).toBeNull();
    expect(await count("verifications", "value", guest.id)).toBe(0);
    // The address is free to register again, and starts with nothing.
    const again = (await createUser(database.db, { email: guest.email, name: "again", locale: "en" }))!;
    expect(await listMemberships(database.db, again.id)).toEqual([]);
  });

  it("never deletes the public demo organization", async () => {
    const demo = await ensureDemoOrganization(database.db);
    const user = await person("demo-member");
    await join(demo, user, "owner");
    expect((await remove(user, [demo.organizationId])).status).toBe("deleted");
    expect(await count("organizations", "id", demo.organizationId)).toBe(1);
  });

  it("tries a file again when the storage fails, and still deletes the account when it keeps failing", async () => {
    const flaky = await person("flaky");
    const own = await organization(flaky);
    const { key } = await content(own, flaky);
    let calls = 0;
    const once: ObjectStorage = Object.assign(Object.create(storage), {
      delete: async (k: string) => {
        if (++calls === 1) throw new Error("storage is away");
        return storage.delete(k);
      },
    });
    expect(await remove(flaky, [own.organizationId], once)).toEqual({ status: "deleted", filesLeft: 0 });
    expect(await storage.exists(key)).toBe(false);

    const unlucky = await person("unlucky");
    const theirs = await organization(unlucky);
    await content(theirs, unlucky);
    const never: ObjectStorage = Object.assign(Object.create(storage), { delete: async () => Promise.reject(new Error("storage is away")) });
    expect(await remove(unlucky, [theirs.organizationId], never)).toEqual({ status: "deleted", filesLeft: 1 });
    expect(await getUser(database.db, unlucky.id)).toBeNull();
  });

  it("answers not_found for an account that is already gone", async () => {
    expect((await remove({ id: randomUUID(), email: "x@example.test" }, [])).status).toBe("not_found");
  });
});
