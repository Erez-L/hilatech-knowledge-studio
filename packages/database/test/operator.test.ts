import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createOperatorDatabase,
  createOrganizationWithOwner,
  createUser,
  insertContactLead,
  migrate,
  operatorActivity,
  operatorAiUsage,
  operatorContactRequests,
  operatorOrganization,
  operatorOrganizations,
  operatorOverview,
  operatorSetBlocked,
  operatorSetContactRequest,
  operatorUsers,
  type Database,
  type OperatorDatabase,
} from "../src/index.ts";
import { appDatabase, OPERATOR_URL, OWNER_URL, resetDatabase } from "./helpers.ts";

/** Planted in every column that holds private content. It must never come out of the operator queries. */
const SECRET = "ks-private-marker-7c1f";
const limits = { inputTokens: 1000, outputTokens: 100 };
const page = { skip: 0, take: 25 };

let app: Database;
let operator: OperatorDatabase;
let owner: pg.Client;
const people = { dana: "", omer: "" };
const orgs = { dana: "", omer: "" };

async function tenant(name: "dana" | "omer") {
  const user = await createUser(app.db, { email: `${name}@example.test`, name, passwordHash: SECRET, locale: "en", emailVerified: true });
  const { organization, workspace } = await createOrganizationWithOwner(app.db, { name: `${name} 100% Ltd`, slug: `${name}-org`, ownerUserId: user!.id });
  people[name] = user!.id;
  orgs[name] = organization.id;
  await owner.query("begin");
  await owner.query("select set_config('app.organization_id', $1, true)", [organization.id]);
  const doc = await owner.query(
    `insert into documents (organization_id, workspace_id, uploaded_by_user_id, title, original_filename, file_type, mime_type, size_bytes, storage_key, status, failure_detail, updated_at)
     values ($1, $2, $3, $4, $4, 'txt', 'text/plain', 1, $4, 'ready', $4, now()),
            ($1, $2, $3, $4, $4, 'txt', 'text/plain', 1, $4, 'failed', $4, now()),
            ($1, $2, $3, $4, $4, 'txt', 'text/plain', 1, $4, 'processing', $4, now() - interval '2 hours') returning id`,
    [organization.id, workspace.id, user!.id, SECRET],
  );
  const conversation = await owner.query(
    "insert into conversations (organization_id, workspace_id, user_id, title, locale) values ($1, $2, $3, $4, 'en') returning id",
    [organization.id, workspace.id, user!.id, SECRET],
  );
  await owner.query(
    `insert into messages (organization_id, conversation_id, role, content, status, error_code, correlation_id)
     values ($1, $2, 'user', $3, 'complete', null, 'c'), ($1, $2, 'assistant', $3, 'failed', $3, 'c')`,
    [organization.id, conversation.rows[0].id, SECRET],
  );
  await owner.query(
    `insert into usage_events (organization_id, workspace_id, user_id, kind, provider, model_id, provider_kind, input_tokens, output_tokens, correlation_id)
     values ($1, $2, $3, 'chat_completion', 'bedrock', 'model-a', 'live', 100, 10, 'c'),
            ($1, $2, $3, 'chat_completion', 'deterministic', 'double', 'test_double', 5000, 5000, 'c')`,
    [organization.id, workspace.id, user!.id],
  );
  await owner.query("insert into ai_budget_days (organization_id, day, input_tokens, output_tokens) values ($1, (now() at time zone 'UTC')::date, 100, 10)", [organization.id]);
  await owner.query(
    `insert into audit_events (organization_id, actor_user_id, actor_kind, action, target_type, target_id, outcome, metadata, correlation_id)
     values ($1, $2, 'user', 'document.uploaded', 'document', $3, 'success', $4, 'c')`,
    [organization.id, user!.id, doc.rows[0].id, JSON.stringify({ note: SECRET })],
  );
  await owner.query("commit");
}

beforeAll(async () => {
  await resetDatabase();
  app = appDatabase();
  operator = createOperatorDatabase(OPERATOR_URL);
  owner = new pg.Client({ connectionString: OWNER_URL });
  await owner.connect();
  await tenant("dana");
  await tenant("omer");
  await insertContactLead(app.db, { name: "Lead", email: "lead@example.test", company: "Acme", message: "Please call", locale: "en", requestId: "r1" });
});

afterAll(async () => {
  await owner.end();
  await operator.close();
  await app.close();
});

const refused = (text: string, pattern: RegExp = /permission denied/) => expect(operator.pool.query(text), text).rejects.toThrow(pattern);

describe("the operator's database role", () => {
  it("cannot read private content, credentials or session tokens", async () => {
    for (const [table, columns] of Object.entries({
      documents: ["title", "original_filename", "storage_key", "failure_detail"],
      messages: ["content", "retrieval", "error_code"],
      users: ["password_hash"],
      sessions: ["token", "ip_address", "user_agent"],
      audit_events: ["metadata"],
      usage_events: ["demo_session_id"],
    })) {
      for (const column of columns) await refused(`select ${column} from ${table}`);
    }
    for (const table of ["document_chunks", "chunk_embeddings", "conversations", "citations", "document_summaries", "accounts", "verifications", "invitations", "workspaces"]) {
      await refused(`select 1 from ${table}`);
    }
  });

  it("can change nothing but a block, a request's status and its own audit rows", async () => {
    await refused("update users set email = 'x@example.test'");
    await refused("delete from users");
    await refused("delete from organizations");
    await refused("delete from documents");
    await refused("update contact_leads set message = 'x'");
    await refused("delete from audit_events");
    await refused("update memberships set role = 'owner'");
    await refused("insert into audit_events (actor_kind, action, outcome, correlation_id) values ('system', 'document.deleted', 'success', 'c')", /row-level security/);
    await refused("insert into audit_events (actor_kind, action, outcome, correlation_id) values ('user', 'operator.user_blocked', 'success', 'c')", /row-level security/);
  });

  it("is not a superuser and does not bypass row level security", async () => {
    const { rows } = await operator.pool.query("select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb from pg_roles where rolname = current_user");
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false });
  });

  it("leaves the application role as closed as before", async () => {
    expect((await app.pool.query("select count(*)::int as n from documents")).rows[0]).toEqual({ n: 0 });
    await expect(app.pool.query("select * from contact_leads")).rejects.toThrow(/permission denied/);
  });

  it("gets its rights again on every migration run, and loses what was added by hand", async () => {
    await owner.query("grant select on document_chunks to hks_operator");
    expect(await migrate(OWNER_URL)).toEqual([]);
    await refused("select 1 from document_chunks");
    expect((await operatorUsers(operator, { ...page, search: "" })).total).toBe(2);
  });
});

describe("operator figures", () => {
  it("cover every organization and carry no private content", async () => {
    const overview = await operatorOverview(operator, 14);
    expect(overview.kpis).toEqual({
      organizations: 2, newOrganizations: 2, users: 2, newUsers: 2, activeUsers: 2, blockedUsers: 0, documents: 6,
      aiCalls: 2, aiFailed: 2, aiTokens: 220, aiCostUsd: null, openRequests: 1,
    });
    expect(overview.daily).toHaveLength(14);
    expect(overview.daily.at(-1)).toEqual({ day: new Date().toISOString().slice(0, 10), signups: 2, aiCalls: 2, aiTokens: 220 });
    expect(overview.attention).toEqual([
      { severity: "bad", code: "documents_stuck", count: 2 },
      { severity: "warn", code: "documents_failed", count: 2 },
      { severity: "warn", code: "ai_failures", count: 2 },
      { severity: "warn", code: "requests_open", count: 1 },
    ]);
    const usage = await operatorAiUsage(operator, 7);
    expect(usage.byModel).toEqual([{ model: "model-a", calls: 2, inputTokens: 200, outputTokens: 20, costUsd: null }]);
    expect(usage.byOrganization.map((o) => o.name).sort()).toEqual(["dana 100% Ltd", "omer 100% Ltd"]);
    expect(usage.daily.at(-1)).toMatchObject({ calls: 2, failed: 2, inputTokens: 200, outputTokens: 20 });

    const detail = await operatorOrganization(operator, orgs.dana, limits);
    expect(detail).toMatchObject({
      name: "dana 100% Ltd", isDemo: false, plan: null, members: 1, documents: 3, aiTokens30d: 110,
      memberList: [{ userId: people.dana, email: "dana@example.test", role: "owner", blocked: false }],
      limits: [{ used: 100, limit: 1000 }, { used: 10, limit: 100 }],
    });
    expect(detail!.lastActivityAt).not.toBeNull();
    expect(detail!.memberList[0]!.lastSeenAt).not.toBeNull();

    const everything = JSON.stringify([
      overview, usage, detail, await operatorOrganizations(operator, { ...page, search: "" }), await operatorUsers(operator, { ...page, search: "" }),
      await operatorActivity(operator, page), await operatorContactRequests(operator, { ...page, status: "all" }),
    ]);
    expect(everything).toContain("document.uploaded");
    expect(everything).not.toContain(SECRET);
  });

  it("search for the typed characters, not for a pattern", async () => {
    const names = async (search: string) => (await operatorOrganizations(operator, { ...page, search })).items.map((o) => o.name);
    expect(await names("DANA")).toEqual(["dana 100% Ltd"]);
    expect(await names("0% L")).toHaveLength(2);
    expect(await names("dana%Ltd")).toEqual([]);
    expect(await names("_ana")).toEqual([]);
    expect((await operatorUsers(operator, { ...page, search: "omer@" })).items.map((u) => u.id)).toEqual([people.omer]);
    expect(await operatorUsers(operator, { skip: 1, take: 1, search: "" })).toMatchObject({ total: 2, items: [{}] });
  });

  it("answer null for a record that does not exist", async () => {
    expect(await operatorOrganization(operator, randomUUID(), limits)).toBeNull();
    expect(await operatorOrganization(operator, "not-an-id", limits)).toBeNull();
    expect(await operatorSetBlocked(operator, randomUUID(), true, "c")).toBeNull();
    expect(await operatorSetContactRequest(operator, randomUUID(), "handled", "c")).toBeNull();
  });
});

describe("operator actions", () => {
  it("block a user, end the sessions of that user only, restore the user, and record both", async () => {
    await owner.query("insert into sessions (user_id, token, expires_at) values ($1, 't1', now() + interval '1 hour'), ($2, 't2', now() + interval '1 hour')", [people.dana, people.omer]);
    expect(await operatorSetBlocked(operator, people.dana, true, "c1")).toEqual({ changed: true });
    expect(await operatorSetBlocked(operator, people.dana, true, "c2")).toEqual({ changed: false });
    expect((await owner.query("select token from sessions")).rows).toEqual([{ token: "t2" }]);
    expect((await operatorUsers(operator, { ...page, search: "", status: "blocked" })).items.map((u) => u.id)).toEqual([people.dana]);
    expect(await operatorSetBlocked(operator, people.dana, false, "c3")).toEqual({ changed: true });
    expect((await operatorUsers(operator, { ...page, search: "", status: "blocked" })).total).toBe(0);

    const { items, hasMore } = await operatorActivity(operator, { ...page, scope: "operator" });
    expect(hasMore).toBe(false);
    expect(items.map((i) => [i.action, i.actor, i.organization, i.target])).toEqual([
      ["operator.user_unblocked", null, null, "dana@example.test"],
      ["operator.user_blocked", null, null, "dana@example.test"],
    ]);
  });

  it("mark a contact request handled and open it again; spam stays out", async () => {
    const [request] = (await operatorContactRequests(operator, { ...page, status: "new" })).items;
    expect(request).toMatchObject({ name: "Lead", email: "lead@example.test", company: "Acme", message: "Please call", status: "new" });
    expect(await operatorSetContactRequest(operator, request!.id, "handled", "c")).toEqual({ changed: true });
    expect(await operatorSetContactRequest(operator, request!.id, "handled", "c")).toEqual({ changed: false });
    expect((await operatorContactRequests(operator, { ...page, status: "new" })).total).toBe(0);
    expect((await operatorContactRequests(operator, { ...page, status: "handled" })).total).toBe(1);
    expect(await operatorSetContactRequest(operator, request!.id, "new", "c")).toEqual({ changed: true });

    await owner.query("update contact_leads set status = 'spam' where id = $1", [request!.id]);
    expect((await operatorContactRequests(operator, { ...page, status: "all" })).total).toBe(0);
    expect(await operatorSetContactRequest(operator, request!.id, "handled", "c")).toBeNull();
  });
});
