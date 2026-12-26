import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createConversation, createOrganizationWithOwner, createUser, ensureDemoOrganization, hasAcceptedLegal, insertContactLead, purgeExpired,
  recordAudit, recordLegalAcceptance, sql, withTenant, type Database, type TenantContext,
} from "../src/index.ts";
import { appDatabase, OWNER_URL, resetDatabase } from "./helpers.ts";

let database: Database;
let owner: pg.Client;
beforeAll(async () => {
  await resetDatabase();
  database = appDatabase();
  owner = new pg.Client({ connectionString: OWNER_URL });
  await owner.connect();
});
afterAll(async () => {
  await database?.close();
  await owner?.end();
});

const names = async (table: string, column: string) => (await owner.query(`select ${column} as value from ${table} order by 1`)).rows.map((r) => r.value as string);
const person = async () => (await createUser(database.db, { email: `${randomUUID()}@example.test`, name: "P", locale: "en" }))!;

describe("deleting expired records", () => {
  it("deletes what is past its time, and nothing else", async () => {
    const user = await person();
    const own = await createOrganizationWithOwner(database.db, { name: "Org", slug: `o-${randomUUID()}`, ownerUserId: user.id });
    const demo = await ensureDemoOrganization(database.db);
    const tenants: Record<string, TenantContext> = {
      demo,
      own: { organizationId: own.organization.id, workspaceId: own.workspace.id },
    };
    const conversation = (where: string, who: { userId: string } | { demoSessionId: string }, title: string, days: number) =>
      withTenant(database.db, tenants[where]!.organizationId, async (tx) => {
        const { id } = await createConversation(tx, tenants[where]!, who, { title, locale: "en" });
        await tx.execute(sql`update conversations set created_at = now() - interval '400 days', last_message_at = now() - make_interval(days => ${days}) where id = ${id}`);
      });
    await conversation("demo", { demoSessionId: "visitor-a" }, "demo old", 31);
    await conversation("demo", { demoSessionId: "visitor-a" }, "demo recent", 29);
    await conversation("own", { userId: user.id }, "account old", 900);

    for (const [name, age] of [["old request", "13 months"], ["recent request", "11 months"]] as const) {
      await insertContactLead(database.db, { name, email: "a@example.test", company: null, message: "m", locale: "en", requestId: name });
      await owner.query("update contact_leads set created_at = now() - $1::interval where name = $2", [age, name]);
    }
    for (const [action, age] of [["old.event", "25 months"], ["recent.event", "23 months"]] as const) {
      await recordAudit(database.db, { organizationId: null, actorUserId: user.id, actorKind: "user", action, outcome: "success", correlationId: "c" });
      await withTenant(database.db, own.organization.id, (tx) =>
        recordAudit(tx, { organizationId: own.organization.id, actorUserId: user.id, actorKind: "user", action, outcome: "success", correlationId: "c" }),
      );
      await owner.query("update audit_events set created_at = now() - $1::interval where action = $2", [age, action]);
    }
    for (const [token, seen, expires] of [["old", "25 months", "-25 months"], ["ended", "23 months", "-23 months"], ["open", "25 months", "1 hour"]] as const) {
      await owner.query("insert into sessions (user_id, token, updated_at, expires_at) values ($1, $2, now() - $3::interval, now() + $4::interval)", [user.id, token, seen, expires]);
    }

    expect(await purgeExpired(database.db)).toEqual({ demoConversations: 1, contactRequests: 1, auditRecords: 2, sessionRecords: 1 });
    expect(await purgeExpired(database.db)).toEqual({ demoConversations: 0, contactRequests: 0, auditRecords: 0, sessionRecords: 0 });

    const titles = async (where: string) =>
      (await withTenant(database.db, tenants[where]!.organizationId, (tx) => tx.execute<{ title: string }>(sql`select title from conversations`))).rows.map((r) => r.title);
    expect(await titles("demo")).toEqual(["demo recent"]);
    expect(await titles("own")).toEqual(["account old"]);
    expect(await names("contact_leads", "name")).toEqual(["recent request"]);
    expect(await names("audit_events", "action")).toEqual(["recent.event", "recent.event"]);
    expect(await names("sessions", "token")).toEqual(["ended", "open"]);
  });

  it("gives the application no other way to delete these records", async () => {
    for (const statement of [sql`delete from contact_leads`, sql`delete from audit_events`, sql`select * from contact_leads`]) {
      await expect(database.db.execute(statement)).rejects.toMatchObject({ cause: { message: expect.stringMatching(/permission denied/) } });
    }
  });
});

describe("acceptance of the terms", () => {
  it("is kept once per version, cannot be rewritten, and goes with the person", async () => {
    const user = await person();
    const row = { userId: user.id, version: "v1", documentHash: "a".repeat(64), locale: "he" as const, source: "sign_up" as const, acceptedAt: new Date("2027-01-01T10:00:00Z") };
    expect(await hasAcceptedLegal(database.db, user.id, "v1")).toBe(false);
    await recordLegalAcceptance(database.db, row);
    await recordLegalAcceptance(database.db, { ...row, documentHash: "b".repeat(64), acceptedAt: new Date() });
    expect(await hasAcceptedLegal(database.db, user.id, "v1")).toBe(true);
    expect(await hasAcceptedLegal(database.db, user.id, "v2")).toBe(false);
    const stored = await owner.query("select document_hash, accepted_at from legal_acceptances where user_id = $1", [user.id]);
    expect(stored.rows).toEqual([{ document_hash: "a".repeat(64), accepted_at: row.acceptedAt }]);
    await expect(database.db.execute(sql`update legal_acceptances set version = 'v2'`)).rejects.toMatchObject({ cause: { message: expect.stringMatching(/permission denied/) } });
    await owner.query("delete from users where id = $1", [user.id]);
    expect((await owner.query("select 1 from legal_acceptances where user_id = $1", [user.id])).rowCount).toBe(0);
  });
});
