import pg from "pg";
import { isUuid } from "./client.ts";

/**
 * Reads and actions of the operator API, across every organization. Connects as `hks_operator`, whose
 * rights are listed in ../operator-access.sql: PostgreSQL itself refuses it private content (titles,
 * file names, passages, questions, answers), credentials and session tokens. Do not run these
 * queries with another role.
 */
export type OperatorDatabase = { pool: pg.Pool; close: () => Promise<void> };

export function createOperatorDatabase(connectionString: string): OperatorDatabase {
  const pool = new pg.Pool({ connectionString, max: 3, statement_timeout: 10_000 });
  pool.on("error", () => {}); // an idle connection that breaks is replaced on the next query
  return { pool, close: () => pool.end() };
}

export type OperatorOrganizationRow = {
  id: string;
  name: string;
  createdAt: string;
  /** This product has no plans. */
  plan: null;
  isDemo: boolean;
  members: number;
  documents: number;
  aiTokens30d: number;
  /** Prices are not recorded in this product. */
  aiCostUsd30d: null;
  lastActivityAt: string | null;
};
export type OperatorUserRow = {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  lastSeenAt: string | null;
  emailVerified: boolean;
  blocked: boolean;
  organizations: { id: string; name: string; role: string }[];
};
export type OperatorAiTotals = { calls: number; inputTokens: number; outputTokens: number; costUsd: null };
export type ContactRequestStatus = "new" | "handled";
export type Paging = { skip: number; take: number };

const DAY = 86_400_000;
/** The AI usage table lists the biggest consumers only. */
const TOP_ORGANIZATIONS = 50;
const iso = (value: Date | null | undefined) => value?.toISOString() ?? null;
/** A search term for ILIKE that matches the typed characters only. */
const contains = (term: string) => (term ? `%${term.replace(/[\\%_]/g, "\\$&")}%` : null);

/** UTC midnight that starts the last `days` days, today included, and their dates. */
function utcRange(days: number, now: Date) {
  const from = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - (days - 1) * DAY;
  return { from: new Date(from), days: Array.from({ length: days }, (_, i) => new Date(from + i * DAY).toISOString().slice(0, 10)) };
}

async function many<T extends pg.QueryResultRow>(db: OperatorDatabase, text: string, values: unknown[] = []): Promise<T[]> {
  return (await db.pool.query<T>(text, values)).rows;
}

// Test doubles are not AI and are left out of every figure, as in usageSince().
const LIVE = "provider_kind = 'live'";

export async function operatorOverview(db: OperatorDatabase, days: number, now = new Date()) {
  const range = utcRange(days, now);
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const [totals, signups, ai, attention] = await Promise.all([
    many<Record<string, number>>(
      db,
      `select
         (select count(*) from organizations)::int as "organizations",
         (select count(*) from organizations where created_at >= $1)::int as "newOrganizations",
         (select count(*) from users)::int as "users",
         (select count(*) from users where created_at >= $1)::int as "newUsers",
         (select count(*) from users where disabled_at is not null)::int as "blockedUsers",
         (select count(*) from (
            select user_id from sessions where updated_at >= $1
            union select user_id from usage_events where created_at >= $1 and user_id is not null
            union select actor_user_id from audit_events where created_at >= $1 and actor_user_id is not null
          ) seen)::int as "activeUsers",
         (select count(*) from documents where status <> 'deleting')::int as "documents",
         (select count(*) from messages where role = 'assistant' and status = 'failed' and created_at >= $1)::int as "aiFailed",
         (select count(*) from contact_leads where status = 'new')::int as "openRequests"`,
      [range.from],
    ),
    many<{ day: string; n: number }>(
      db,
      `select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as n from users where created_at >= $1 group by 1`,
      [range.from],
    ),
    aiDaily(db, range.from),
    many<{ ai: number; failed: number; stuck: number; requests: number }>(
      db,
      `select
         (select count(*) from messages where role = 'assistant' and status = 'failed' and created_at >= $1)::int as ai,
         (select count(*) from documents where status = 'failed' and updated_at >= $2)::int as failed,
         (select count(*) from documents where status in ('queued', 'processing') and updated_at < $3)::int as stuck,
         (select count(*) from contact_leads where status = 'new')::int as requests`,
      [ago(DAY), ago(7 * DAY), ago(3_600_000)],
    ),
  ]);
  const t = totals[0]!;
  const a = attention[0]!;
  const signupsByDay = new Map(signups.map((r) => [r.day, r.n]));
  const aiByDay = new Map(ai.map((r) => [r.day, r]));
  return {
    days,
    kpis: {
      organizations: t.organizations!,
      newOrganizations: t.newOrganizations!,
      users: t.users!,
      newUsers: t.newUsers!,
      activeUsers: t.activeUsers!,
      blockedUsers: t.blockedUsers!,
      documents: t.documents!,
      aiCalls: ai.reduce((sum, r) => sum + r.calls, 0),
      aiFailed: t.aiFailed!,
      aiTokens: ai.reduce((sum, r) => sum + r.inputTokens + r.outputTokens, 0),
      aiCostUsd: null,
      openRequests: t.openRequests!,
    },
    plans: null,
    daily: range.days.map((day) => {
      const d = aiByDay.get(day);
      return { day, signups: signupsByDay.get(day) ?? 0, aiCalls: d?.calls ?? 0, aiTokens: d ? d.inputTokens + d.outputTokens : 0 };
    }),
    attention: (
      [
        { severity: "bad", code: "documents_stuck", count: a.stuck },
        { severity: "warn", code: "documents_failed", count: a.failed },
        { severity: "warn", code: "ai_failures", count: a.ai },
        { severity: "warn", code: "requests_open", count: a.requests },
      ] as const
    ).filter((item) => item.count > 0),
  };
}

type AiDay = { day: string; calls: number; failed: number; inputTokens: number; outputTokens: number; costUsd: null };

/** `calls` counts every request to a model (answers, embeddings, page reading, summaries); `failed` counts answers that failed. */
async function aiDaily(db: OperatorDatabase, from: Date): Promise<AiDay[]> {
  const rows = await many<Record<"calls" | "failed" | "input" | "output", string> & { day: string }>(
    db,
    `select day, sum(calls) as calls, sum(failed) as failed, sum(input) as input, sum(output) as output from (
       select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*) as calls, 0 as failed,
              sum(input_tokens) as input, sum(output_tokens) as output
         from usage_events where ${LIVE} and created_at >= $1 group by 1
       union all
       select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD'), 0, count(*), 0, 0
         from messages where role = 'assistant' and status = 'failed' and created_at >= $1 group by 1
     ) parts group by day`,
    [from],
  );
  return rows.map((r) => ({
    day: r.day, calls: Number(r.calls), failed: Number(r.failed), inputTokens: Number(r.input), outputTokens: Number(r.output), costUsd: null,
  }));
}

export async function operatorAiUsage(db: OperatorDatabase, days: number, now = new Date()) {
  const range = utcRange(days, now);
  type Row = { calls: string; input: string; output: string };
  const sums = "count(*) as calls, sum(input_tokens) as input, sum(output_tokens) as output";
  const [daily, models, organizations] = await Promise.all([
    aiDaily(db, range.from),
    many<Row & { model: string }>(
      db,
      `select model_id as model, ${sums} from usage_events where ${LIVE} and created_at >= $1 group by 1 order by count(*) desc, 1`,
      [range.from],
    ),
    many<Row & { id: string; name: string }>(
      db,
      `select o.id, o.name, u.calls, u.input, u.output from (
         select organization_id, ${sums} from usage_events where ${LIVE} and created_at >= $1 group by 1
         order by sum(input_tokens) + sum(output_tokens) desc limit ${TOP_ORGANIZATIONS}
       ) u join organizations o on o.id = u.organization_id order by u.input + u.output desc, o.id`,
      [range.from],
    ),
  ]);
  const totals = (r: Row): OperatorAiTotals => ({ calls: Number(r.calls), inputTokens: Number(r.input), outputTokens: Number(r.output), costUsd: null });
  const byDay = new Map(daily.map((d) => [d.day, d]));
  return {
    days,
    daily: range.days.map((day): AiDay => byDay.get(day) ?? { day, calls: 0, failed: 0, inputTokens: 0, outputTokens: 0, costUsd: null }),
    byModel: models.map((m) => ({ model: m.model, ...totals(m) })),
    byOrganization: organizations.map((o) => ({ id: o.id, name: o.name, ...totals(o) })),
  };
}

const organizationColumns = `
  o.id, o.name, o.created_at as "createdAt", o.kind,
  (select count(*) from memberships m where m.organization_id = o.id)::int as members,
  (select count(*) from documents d where d.organization_id = o.id and d.status <> 'deleting')::int as documents,
  (select coalesce(sum(u.input_tokens + u.output_tokens), 0) from usage_events u
    where u.organization_id = o.id and u.${LIVE} and u.created_at >= now() - interval '30 days') as tokens,
  greatest(
    (select max(u.created_at) from usage_events u where u.organization_id = o.id),
    (select max(e.created_at) from audit_events e where e.organization_id = o.id and e.action not like 'operator.%')
  ) as "lastActivityAt"`;
type OrganizationRecord = {
  id: string; name: string; createdAt: Date; kind: string; members: number; documents: number; tokens: string; lastActivityAt: Date | null;
};
const organizationRow = (r: OrganizationRecord): OperatorOrganizationRow => ({
  id: r.id, name: r.name, createdAt: r.createdAt.toISOString(), plan: null, isDemo: r.kind === "demo", members: r.members,
  documents: r.documents, aiTokens30d: Number(r.tokens), aiCostUsd30d: null, lastActivityAt: iso(r.lastActivityAt),
});

export async function operatorOrganizations(db: OperatorDatabase, query: Paging & { search: string }) {
  const where = "($1::text is null or o.name ilike $1)";
  const [count, rows] = await Promise.all([
    many<{ n: number }>(db, `select count(*)::int as n from organizations o where ${where}`, [contains(query.search)]),
    many<OrganizationRecord>(
      db,
      `select ${organizationColumns} from organizations o where ${where} order by o.created_at desc, o.id offset $2 limit $3`,
      [contains(query.search), query.skip, query.take],
    ),
  ]);
  return { total: count[0]!.n, items: rows.map(organizationRow) };
}

/** Null when there is no such organization. `limits` are the server-wide daily AI limits, which apply to each organization. */
export async function operatorOrganization(db: OperatorDatabase, id: string, limits: { inputTokens: number; outputTokens: number }, now = new Date()) {
  if (!isUuid(id)) return null;
  const [row] = await many<OrganizationRecord>(db, `select ${organizationColumns} from organizations o where o.id = $1`, [id]);
  if (!row) return null;
  const [members, budget] = await Promise.all([
    many<{ userId: string; email: string; name: string | null; role: string; joinedAt: Date; blocked: boolean }>(
      db,
      `select m.user_id as "userId", u.email, u.name, m.role, m.created_at as "joinedAt", u.disabled_at is not null as blocked
         from memberships m join users u on u.id = m.user_id where m.organization_id = $1 order by m.created_at, m.user_id`,
      [id],
    ),
    many<{ input: string; output: string }>(
      db,
      `select input_tokens as input, output_tokens as output from ai_budget_days where organization_id = $1 and day = $2`,
      [id, now.toISOString().slice(0, 10)],
    ),
  ]);
  const seen = await lastSeen(db, members.map((m) => m.userId));
  return {
    ...organizationRow(row),
    memberList: members.map((m) => ({
      userId: m.userId, email: m.email, name: m.name ?? "", role: m.role, joinedAt: m.joinedAt.toISOString(),
      lastSeenAt: iso(seen.get(m.userId)), blocked: m.blocked,
    })),
    limits: [
      { key: "ai_input_tokens_daily", label: "AI input tokens today", used: Number(budget[0]?.input ?? 0), limit: limits.inputTokens },
      { key: "ai_output_tokens_daily", label: "AI output tokens today", used: Number(budget[0]?.output ?? 0), limit: limits.outputTokens },
    ],
  };
}

/** Sessions are deleted when they end, so the last use of a signed-out person comes from their usage and audit rows. */
async function lastSeen(db: OperatorDatabase, userIds: string[]): Promise<Map<string, Date>> {
  if (userIds.length === 0) return new Map();
  const rows = await many<{ id: string; at: Date }>(
    db,
    `select id, max(at) as at from (
       select user_id as id, max(updated_at) as at from sessions where user_id = any($1) group by 1
       union all select user_id, max(created_at) from usage_events where user_id = any($1) group by 1
       union all select actor_user_id, max(created_at) from audit_events where actor_user_id = any($1) group by 1
     ) seen group by id`,
    [userIds],
  );
  return new Map(rows.map((r) => [r.id, r.at]));
}

export async function operatorUsers(db: OperatorDatabase, query: Paging & { search: string; status?: "active" | "blocked" }) {
  const where = "($1::text is null or email ilike $1 or name ilike $1) and ($2::boolean is null or (disabled_at is not null) = $2)";
  const filter = [contains(query.search), query.status ? query.status === "blocked" : null];
  const [count, rows] = await Promise.all([
    many<{ n: number }>(db, `select count(*)::int as n from users where ${where}`, filter),
    many<{ id: string; email: string; name: string | null; createdAt: Date; emailVerified: boolean; blocked: boolean }>(
      db,
      `select id, email, name, created_at as "createdAt", email_verified as "emailVerified", disabled_at is not null as blocked
         from users where ${where} order by created_at desc, id offset $3 limit $4`,
      [...filter, query.skip, query.take],
    ),
  ]);
  const ids = rows.map((r) => r.id);
  const [seen, memberships] = await Promise.all([
    lastSeen(db, ids),
    many<{ userId: string; id: string; name: string; role: string }>(
      db,
      `select m.user_id as "userId", o.id, o.name, m.role from memberships m join organizations o on o.id = m.organization_id
        where m.user_id = any($1) order by m.created_at, o.id`,
      [ids],
    ),
  ]);
  return {
    total: count[0]!.n,
    items: rows.map(
      (u): OperatorUserRow => ({
        id: u.id, email: u.email, name: u.name ?? "", createdAt: u.createdAt.toISOString(), lastSeenAt: iso(seen.get(u.id)),
        emailVerified: u.emailVerified, blocked: u.blocked,
        organizations: memberships.filter((m) => m.userId === u.id).map(({ id, name, role }) => ({ id, name, role })),
      }),
    ),
  };
}

/** The audit trail of every organization, without its metadata. Sign-ins are not recorded in this product. */
export async function operatorActivity(db: OperatorDatabase, query: Paging & { scope?: "operator" }) {
  const rows = await many<{
    id: string; at: Date; action: string; actor: string | null; orgId: string | null; orgName: string | null; target: string | null; outcome: string;
  }>(
    db,
    `select e.id, e.created_at as at, e.action, e.outcome, a.email as actor, o.id as "orgId", o.name as "orgName",
            case when e.action like 'operator.user_%' then t.email end as target
       from audit_events e
       left join users a on a.id = e.actor_user_id
       left join organizations o on o.id = e.organization_id
       left join users t on t.id = e.target_id
      where ($1::text is null or e.action like $1 || '.%')
      order by e.created_at desc, e.id offset $2 limit $3`,
    [query.scope ?? null, query.skip, query.take + 1],
  );
  return {
    hasMore: rows.length > query.take,
    items: rows.slice(0, query.take).map((r) => ({
      id: r.id, at: r.at.toISOString(), action: r.outcome === "denied" ? `${r.action}_denied` : r.action, actor: r.actor,
      organization: r.orgId && r.orgName !== null ? { id: r.orgId, name: r.orgName } : null, target: r.target,
    })),
  };
}

export async function operatorContactRequests(db: OperatorDatabase, query: Paging & { status: ContactRequestStatus | "all" }) {
  const where = "status in ('new', 'handled') and ($1 = 'all' or status = $1)";
  const [count, rows] = await Promise.all([
    many<{ n: number }>(db, `select count(*)::int as n from contact_leads where ${where}`, [query.status]),
    many<{
      id: string; name: string; email: string; company: string | null; message: string | null; locale: string; status: ContactRequestStatus; createdAt: Date;
    }>(
      db,
      `select id, name, email, company, message, locale, status, created_at as "createdAt" from contact_leads
        where ${where} order by created_at desc, id offset $2 limit $3`,
      [query.status, query.skip, query.take],
    ),
  ]);
  return { total: count[0]!.n, items: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) };
}

/** Runs one change and its audit row together: neither is stored without the other. */
async function change(
  db: OperatorDatabase,
  work: (client: pg.PoolClient) => Promise<"changed" | "unchanged" | "not_found">,
  audit: { action: string; targetType: string; targetId: string; correlationId: string },
): Promise<{ changed: boolean } | null> {
  const client = await db.pool.connect();
  let broken: Error | undefined;
  try {
    await client.query("begin");
    const result = await work(client);
    if (result === "changed") {
      await client.query(
        `insert into audit_events (actor_kind, action, target_type, target_id, outcome, correlation_id)
         values ('system', $1, $2, $3, 'success', $4)`,
        [audit.action, audit.targetType, audit.targetId, audit.correlationId],
      );
    }
    await client.query("commit");
    return result === "not_found" ? null : { changed: result === "changed" };
  } catch (error) {
    await client.query("rollback").catch((rollback: Error) => (broken = rollback));
    throw error;
  } finally {
    client.release(broken);
  }
}

/** Blocks an account or restores it. Blocking deletes its sessions; auth.ts opens no new one for a disabled user. Null: no such user. */
export async function operatorSetBlocked(db: OperatorDatabase, userId: string, blocked: boolean, correlationId: string) {
  if (!isUuid(userId)) return null;
  return change(
    db,
    async (client) => {
      const updated = await client.query(
        `update users set disabled_at = ${blocked ? "now()" : "null"}, updated_at = now() where id = $1 and (disabled_at is null) = $2`,
        [userId, blocked],
      );
      if (updated.rowCount === 0) {
        return (await client.query("select id from users where id = $1", [userId])).rowCount ? "unchanged" : "not_found";
      }
      if (blocked) await client.query("delete from sessions where user_id = $1", [userId]);
      return "changed";
    },
    { action: blocked ? "operator.user_blocked" : "operator.user_unblocked", targetType: "user", targetId: userId, correlationId },
  );
}

/** Null: no such request. */
export async function operatorSetContactRequest(db: OperatorDatabase, id: string, status: ContactRequestStatus, correlationId: string) {
  if (!isUuid(id)) return null;
  return change(
    db,
    async (client) => {
      const updated = await client.query("update contact_leads set status = $2 where id = $1 and status in ('new', 'handled') and status <> $2", [id, status]);
      if (updated.rowCount) return "changed";
      return (await client.query("select id from contact_leads where id = $1 and status <> 'spam'", [id])).rowCount ? "unchanged" : "not_found";
    },
    { action: status === "handled" ? "operator.request_handled" : "operator.request_reopened", targetType: "contact_request", targetId: id, correlationId },
  );
}
