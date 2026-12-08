import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { BASE, Client, confirmSignUp, invitationToken, joinByInvitation, lastLink, outbox, ownerQuery, PASSWORD, register, startSignUp, waitForDocument } from "./client.ts";

/**
 * Real HTTP against a running server (see scripts/http-tests.sh).
 * AI providers are DETERMINISTIC TEST DOUBLES here.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const sample = (name: string) => readFile(path.join(here, "..", "..", "..", "..", "samples", "northstar", "en", name));

type Registered = Awaited<ReturnType<typeof register>>;
let alice: Registered; // owner of organization A
let bob: Registered; // owner of organization B
let handbookId: string;
let aliceConversationId: string;

beforeAll(async () => {
  alice = await register("alice");
  bob = await register("bob");
  const upload = await alice.client.upload("customer-support-handbook.pdf", await sample("customer-support-handbook.pdf"));
  expect(upload.status).toBe(202);
  handbookId = (await upload.json()).document.id;
  expect((await waitForDocument(alice.client, handbookId)).status).toBe("ready");
});

describe("authentication", () => {
  it("creates the account's own organization and default workspace on sign-up", () => {
    expect(alice.me).toMatchObject({ role: "owner", organization: { kind: "standard" }, pipeline: { mode: "sample", answering: true } });
    expect(alice.organizationId).not.toBe(bob.organizationId);
    expect(alice.me.user.email).toBe(alice.email);
  });

  it("creates no account until the email address is confirmed", async () => {
    const client = new Client();
    const email = `unverified-${Date.now()}@example.test`;
    expect((await startSignUp(client, { name: "u", email })).status).toBe(202);
    expect((await client.get("/api/v1/me")).status).toBe(401);
    // Nothing is written before confirmation, so signing in fails like any unknown address.
    expect((await ownerQuery("select count(*)::int as n from users where email = $1", [email]))[0].n).toBe(0);
    const denied = await client.post("/api/auth/sign-in/email", { email, password: PASSWORD });
    expect(denied.status).toBe(401);
    const message = (await outbox()).find((m) => m.to === email)!;
    expect(message).toMatchObject({ kind: "verify_email", subject: "Confirm your email address" });
    expect(await lastLink(email, "verify_email")).toContain(`${BASE}/en/verify-email?token=`);
    expect((await confirmSignUp(client, email)).status).toBe(201);
    expect((await client.post("/api/auth/sign-in/email", { email, password: PASSWORD })).ok).toBe(true);
    expect((await client.get("/api/v1/me")).status).toBe(200);
    // The link works once.
    expect((await confirmSignUp(new Client(), email)).status).toBe(404);
  });

  it("keeps the auth library's own sign-up endpoint closed", async () => {
    const email = `direct-${Date.now()}@example.test`;
    const direct = await new Client().post("/api/auth/sign-up/email", { name: "d", email, password: PASSWORD });
    expect(direct.ok).toBe(false);
    expect((await ownerQuery("select count(*)::int as n from users where email = $1", [email]))[0].n).toBe(0);
  });

  it("sends Hebrew email to a user who registered in Hebrew", async () => {
    const client = new Client();
    const email = `he-${Date.now()}@example.test`;
    await startSignUp(client, { name: "דנה", email, locale: "he" });
    await lastLink(email, "verify_email");
    expect((await outbox()).find((m) => m.to === email)!.subject).toBe("אישור כתובת האימייל שלך");
  });

  it("rejects weak passwords and does not reveal whether an email is registered", async () => {
    const client = new Client();
    const weak = await startSignUp(client, { name: "w", email: `weak-${Date.now()}@example.test`, password: "short" });
    expect(weak.status).toBe(422);
    const wrongPassword = await client.post("/api/auth/sign-in/email", { email: alice.email, password: "definitely wrong password" });
    const unknownUser = await client.post("/api/auth/sign-in/email", { email: `nobody-${Date.now()}@example.test`, password: "definitely wrong password" });
    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect((await wrongPassword.json()).code).toBe((await unknownUser.json()).code);
    // Registering an existing address answers like a new one and creates nothing.
    const before = (await ownerQuery("select count(*)::int as n from users where email = $1", [alice.email]))[0].n;
    const again = await startSignUp(new Client(), { name: "x", email: alice.email });
    expect(again.status).toBe(202);
    expect((await ownerQuery("select count(*)::int as n from users where email = $1", [alice.email]))[0].n).toBe(before);
  });

  it("stores passwords only as hashes, in the auth library's table", async () => {
    const rows = await ownerQuery(
      "select a.password, u.password_hash from accounts a join users u on u.id = a.user_id where u.email = $1 and a.provider_id = 'credential'",
      [alice.email],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].password).not.toContain(PASSWORD);
    expect(rows[0].password.length).toBeGreaterThan(40);
    expect(rows[0].password_hash).toBeNull();
  });

  it("sets an HttpOnly, SameSite session cookie", async () => {
    const client = new Client();
    const response = await client.post("/api/auth/sign-in/email", { email: alice.email, password: PASSWORD });
    const cookie = response.headers.getSetCookie().find((c) => c.includes("session_token"))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//i);
  });

  it("rate-limits repeated sign-in attempts per client address", async () => {
    const attacker = new Client();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      statuses.push((await attacker.post("/api/auth/sign-in/email", { email: alice.email, password: `guess number ${i} wrong` })).status);
    }
    expect(statuses.slice(0, 8).every((s) => s === 401)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
    // A different address is unaffected.
    expect((await new Client().post("/api/auth/sign-in/email", { email: alice.email, password: PASSWORD })).status).toBe(200);
  });

  it("signs out, and a revoked or expired session stops working", async () => {
    const session = await register("carol");
    const saved = session.client.rawCookies();
    expect((await session.client.post("/api/auth/sign-out")).ok).toBe(true);
    expect((await session.client.get("/api/v1/me")).status).toBe(401);
    // Replaying the old cookie after sign-out fails: the session row is gone.
    session.client.setCookies(saved);
    expect((await session.client.get("/api/v1/me")).status).toBe(401);

    // Two devices; one revokes all sessions.
    const laptop = new Client();
    const phone = new Client();
    await laptop.post("/api/auth/sign-in/email", { email: session.email, password: PASSWORD });
    await phone.post("/api/auth/sign-in/email", { email: session.email, password: PASSWORD });
    expect((await phone.get("/api/v1/me")).status).toBe(200);
    expect((await laptop.post("/api/auth/revoke-other-sessions")).ok).toBe(true);
    expect((await phone.get("/api/v1/me")).status).toBe(401);
    expect((await laptop.get("/api/v1/me")).status).toBe(200);

    // Expiry is enforced on the server.
    await ownerQuery("update sessions set expires_at = now() - interval '1 minute' where user_id = $1", [session.userId]);
    expect((await laptop.get("/api/v1/me")).status).toBe(401);
  });

  it("resets a password by emailed link and revokes existing sessions", async () => {
    const user = await register("dave");
    const anonymous = new Client();
    expect((await anonymous.post("/api/auth/request-password-reset", { email: user.email, redirectTo: "/en/reset-password" })).ok).toBe(true);
    // Unknown addresses get the same answer and no email.
    const unknown = `ghost-${Date.now()}@example.test`;
    expect((await anonymous.post("/api/auth/request-password-reset", { email: unknown, redirectTo: "/en/reset-password" })).ok).toBe(true);
    expect((await outbox()).some((m) => m.to === unknown)).toBe(false);

    const link = await lastLink(user.email, "reset_password");
    const token = new URL(link).pathname.split("/").pop()!;
    const newPassword = "an entirely new passphrase 77";
    expect((await anonymous.post("/api/auth/reset-password", { token, newPassword })).ok).toBe(true);
    expect((await user.client.get("/api/v1/me")).status).toBe(401); // old session revoked
    expect((await new Client().post("/api/auth/sign-in/email", { email: user.email, password: PASSWORD })).status).toBe(401);
    expect((await new Client().post("/api/auth/sign-in/email", { email: user.email, password: newPassword })).status).toBe(200);
    // The token cannot be used twice.
    expect((await anonymous.post("/api/auth/reset-password", { token, newPassword: "yet another passphrase 88" })).ok).toBe(false);
  });

  it("refuses sign-in for a disabled account", async () => {
    const user = await register("erin");
    await ownerQuery("update users set disabled_at = now() where id = $1", [user.userId]);
    const response = await new Client().post("/api/auth/sign-in/email", { email: user.email, password: PASSWORD });
    expect(response.ok).toBe(false);
  });
});

describe("every API endpoint requires a session", () => {
  const id = "00000000-0000-4000-8000-000000000000";
  const cases: [string, string][] = [
    ["GET", "/api/v1/me"], ["GET", "/api/v1/documents"], ["POST", "/api/v1/documents"], ["GET", `/api/v1/documents/${id}`],
    ["DELETE", `/api/v1/documents/${id}`], ["GET", `/api/v1/documents/${id}/file`], ["GET", `/api/v1/documents/${id}/content`],
    ["POST", `/api/v1/documents/${id}/retry`], ["GET", "/api/v1/conversations"], ["GET", `/api/v1/conversations/${id}`],
    ["DELETE", `/api/v1/conversations/${id}`], ["POST", "/api/v1/chat"], ["GET", "/api/v1/usage"], ["GET", "/api/v1/members"],
    ["PATCH", `/api/v1/members/${id}`], ["DELETE", `/api/v1/members/${id}`],
    ["GET", "/api/v1/invitations"], ["POST", "/api/v1/invitations"], ["DELETE", `/api/v1/invitations/${id}`],
  ];
  it.each(cases)("%s %s → 401", async (method, url) => {
    const response = await new Client().request(url, { method, json: method === "GET" ? undefined : {} });
    expect(response.status).toBe(401);
    expect((await response.json()).error).toMatchObject({ code: "unauthenticated" });
    expect(response.headers.get("x-request-id")).toBeTruthy();
  });
});

describe("cross-site request protection", () => {
  it("refuses state-changing requests without our Origin", async () => {
    const noOrigin = await alice.client.request("/api/v1/chat", { method: "POST", json: { question: "x", locale: "en" }, origin: null });
    expect(noOrigin.status).toBe(403);
    const foreign = await alice.client.request(`/api/v1/documents/${handbookId}`, { method: "DELETE", origin: "https://evil.example" });
    expect(foreign.status).toBe(403);
    expect((await alice.client.getJson(`/api/v1/documents/${handbookId}`)).document.status).toBe("ready");
  });
});

describe("documents", () => {
  it("lists, searches and describes documents without exposing storage details", async () => {
    const list = await alice.client.getJson("/api/v1/documents");
    expect(list.documents).toHaveLength(1);
    const doc = list.documents[0];
    expect(doc).toMatchObject({ id: handbookId, title: "Customer support handbook", fileType: "pdf", status: "ready", pageCount: 12, language: "en" });
    expect(JSON.stringify(doc)).not.toMatch(/storageKey|storage_key|sha256|org\//);
    expect((await alice.client.getJson("/api/v1/documents?q=HANDBOOK")).documents).toHaveLength(1);
    expect((await alice.client.getJson("/api/v1/documents?q=nothing-like-this")).documents).toHaveLength(0);
  });

  it("serves extracted text by page", async () => {
    const page = await alice.client.getJson(`/api/v1/documents/${handbookId}/content?page=7`);
    expect(page.document.pageCount).toBe(12);
    expect(page.chunks.length).toBeGreaterThan(0);
    expect(page.chunks.map((c: any) => c.text).join(" ")).toContain("first response within 30 minutes");
    expect(page.chunks.every((c: any) => c.pageNumber === 7)).toBe(true);
    expect((await alice.client.get(`/api/v1/documents/${handbookId}/content?page=0`)).status).toBe(422);
  });

  it("downloads the original file with safe headers", async () => {
    const response = await alice.client.get(`/api/v1/documents/${handbookId}/file`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(response.headers.get("content-disposition")).toMatch(/^inline; filename="document\.pdf"/);
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe("%PDF-");
    expect(bytes.byteLength).toBe((await sample("customer-support-handbook.pdf")).byteLength);
  });

  it("validates uploads on the server", async () => {
    const tooBig = await alice.client.upload("big.txt", new Uint8Array(2 * 1024 * 1024 + 70 * 1024).fill(65));
    expect(tooBig.status).toBe(413);
    const disguised = await alice.client.upload("report.pdf", new TextEncoder().encode("this is not a pdf"));
    expect(disguised.status).toBe(415);
    const executable = await alice.client.upload("tool.exe", new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]));
    expect(executable.status).toBe(415);
    const noFile = await alice.client.request("/api/v1/documents", { method: "POST", body: new FormData() });
    expect(noFile.status).toBe(422);
    const traversal = await alice.client.upload("../../etc/passwd.txt", new TextEncoder().encode("A harmless note about parking permits."));
    expect(traversal.status).toBe(202);
    const stored = (await traversal.json()).document;
    expect(stored.filename).toBe("passwd.txt");
    expect(stored.title).toBe("Passwd");
    await waitForDocument(alice.client, stored.id);
    expect((await alice.client.request(`/api/v1/documents/${stored.id}`, { method: "DELETE" })).status).toBe(200);
  });

  it("reports a damaged file as failed and lets the uploader retry", async () => {
    const upload = await alice.client.upload("damaged.pdf", (await sample("customer-support-handbook.pdf")).subarray(0, 900));
    const { document } = await upload.json();
    const failed = await waitForDocument(alice.client, document.id);
    expect(failed).toMatchObject({ status: "failed", failureCode: "malformed_file" });
    expect((await alice.client.post(`/api/v1/documents/${document.id}/retry`)).status).toBe(202);
    expect((await waitForDocument(alice.client, document.id)).status).toBe("failed");
    await alice.client.request(`/api/v1/documents/${document.id}`, { method: "DELETE" });
  });
});

describe("chat", () => {
  it("streams a grounded answer with citations and saves the conversation", async () => {
    const { response, events, text } = await alice.client.ask("Priority 1 tickets receive a first response within how many minutes during business hours?");
    expect(response.status).toBe(200);
    expect(events[0]).toMatchObject({ type: "start", pipelineMode: "sample" });
    const done = events.at(-1);
    expect(done).toMatchObject({ type: "done", status: "complete", answerStatus: "answered" });
    expect(done.sources[0]).toMatchObject({ label: "S1", documentId: handbookId, pageNumber: 7 });
    expect(events.filter((e) => e.type === "citation").map((e) => e.source.label)).toEqual(done.sources.map((s: any) => s.label));
    expect(text.length).toBeGreaterThan(20);
    aliceConversationId = events[0].conversationId;

    const list = await alice.client.getJson("/api/v1/conversations");
    expect(list.conversations[0]).toMatchObject({ id: aliceConversationId });
    const thread = await alice.client.getJson(`/api/v1/conversations/${aliceConversationId}`);
    expect(thread.messages.map((m: any) => m.role)).toEqual(["user", "assistant"]);
    expect(thread.messages[1]).toMatchObject({ pipelineMode: "sample", answerStatus: "answered" });
    expect(thread.messages[1].citations[0]).toMatchObject({ label: "S1", documentId: handbookId, pageNumber: 7, sourceState: "available" });

    const usage = await alice.client.getJson("/api/v1/usage");
    expect(usage.today.questions).toBeGreaterThanOrEqual(1);
    expect(usage.today).toMatchObject({ inputTokens: 0, outputTokens: 0 }); // test doubles are not spend
  });

  it("answers 'not enough evidence' with no citations", async () => {
    const { events, text } = await alice.client.ask("Zebra quantum xylophone marmalade?");
    expect(events.at(-1)).toMatchObject({ type: "done", answerStatus: "insufficient_evidence", sources: [] });
    expect(text).toBe("");
  });

  it("validates the request body", async () => {
    expect((await alice.client.post("/api/v1/chat", { question: "", locale: "en" })).status).toBe(422);
    expect((await alice.client.post("/api/v1/chat", { question: "x".repeat(2001), locale: "en" })).status).toBe(422);
    expect((await alice.client.post("/api/v1/chat", { question: "ok", locale: "fr" })).status).toBe(422);
    expect((await alice.client.request("/api/v1/chat", { method: "POST", body: "{not json", headers: { "content-type": "application/json" } })).status).toBe(400);
  });
});

describe("tenant isolation over HTTP", () => {
  it("says where a cited passage sits on its PDF page, and only for the document's own passages", async () => {
    const page = await alice.client.getJson(`/api/v1/documents/${handbookId}/content?page=7`);
    const chunk = page.chunks.find((c: any) => c.text.includes("first response within 30 minutes"));
    const found = await alice.client.getJson(`/api/v1/documents/${handbookId}/pages/7/highlight?chunk=${chunk.id}`);
    expect(found.rects.length).toBeGreaterThan(0);
    for (const rect of found.rects) {
      for (const value of [rect.x, rect.y, rect.width, rect.height]) expect(value).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(1.001);
      expect(rect.y + rect.height).toBeLessThanOrEqual(1.001);
    }
    // The passage is not on another page; a made-up or missing passage id is not found.
    expect((await alice.client.getJson(`/api/v1/documents/${handbookId}/pages/1/highlight?chunk=${chunk.id}`)).rects).toEqual([]);
    expect((await alice.client.get(`/api/v1/documents/${handbookId}/pages/7/highlight?chunk=${randomUUID()}`)).status).toBe(404);
    expect((await alice.client.get(`/api/v1/documents/${handbookId}/pages/7/highlight`)).status).toBe(404);
    expect((await bob.client.get(`/api/v1/documents/${handbookId}/pages/7/highlight?chunk=${chunk.id}`)).status).toBe(404);
  });

  it("another organization cannot see, read, download, retry or delete a document by id", async () => {
    expect((await bob.client.getJson("/api/v1/documents")).documents).toEqual([]);
    for (const [method, url] of [
      ["GET", `/api/v1/documents/${handbookId}`],
      ["GET", `/api/v1/documents/${handbookId}/file`],
      ["GET", `/api/v1/documents/${handbookId}/content`],
      ["GET", `/api/v1/documents/${handbookId}/content?page=7`],
      ["POST", `/api/v1/documents/${handbookId}/retry`],
      ["DELETE", `/api/v1/documents/${handbookId}`],
    ] as const) {
      const response = await bob.client.request(url, { method, json: method === "GET" ? undefined : {} });
      expect(response.status, `${method} ${url}`).toBe(404);
    }
    expect((await alice.client.getJson(`/api/v1/documents/${handbookId}`)).document.status).toBe("ready");
  });

  it("naming another organization in the header, query or body changes nothing", async () => {
    bob.client.organizationId = alice.organizationId; // not a member
    const me = await bob.client.getJson("/api/v1/me");
    expect(me.organization.id).toBe(bob.organizationId);
    expect((await bob.client.getJson("/api/v1/documents")).documents).toEqual([]);
    expect((await bob.client.getJson(`/api/v1/documents?organizationId=${alice.organizationId}&workspaceId=x`)).documents).toEqual([]);
    expect((await bob.client.get(`/api/v1/documents/${handbookId}/file`)).status).toBe(404);
    const smuggled = await bob.client.post("/api/v1/chat", {
      question: "Priority 1 tickets receive a first response within how many minutes?", locale: "en",
      organizationId: alice.organizationId, workspaceId: alice.me.organization.id,
    });
    const raw = await smuggled.text();
    expect(raw).not.toContain("30 minutes");
    expect(raw).not.toContain(handbookId);
    bob.client.organizationId = null;
  });

  it("vector search never returns another organization's passages", async () => {
    const { events, text } = await bob.client.ask("Priority 1 tickets receive a first response within how many minutes during business hours?");
    const done = events.at(-1);
    expect(done).toMatchObject({ type: "done", answerStatus: "insufficient_evidence", sources: [] });
    expect(text).toBe("");
    expect(JSON.stringify(events)).not.toContain(handbookId);
  });

  it("another organization cannot read, continue or delete a conversation", async () => {
    expect((await bob.client.get(`/api/v1/conversations/${aliceConversationId}`)).status).toBe(404);
    expect((await bob.client.request(`/api/v1/conversations/${aliceConversationId}`, { method: "DELETE" })).status).toBe(404);
    const { events } = await bob.client.ask("follow up", { conversationId: aliceConversationId });
    expect(events).toEqual([{ type: "error", code: "not_found", messageId: null }]);
    expect((await alice.client.getJson(`/api/v1/conversations/${aliceConversationId}`)).messages).toHaveLength(2);
  });

  it("another organization cannot list or change members", async () => {
    const members = await bob.client.getJson("/api/v1/members");
    expect(members.members.map((m: any) => m.userId)).toEqual([bob.userId]);
    expect((await bob.client.request(`/api/v1/members/${alice.userId}`, { method: "PATCH", json: { role: "member" } })).status).toBe(404);
    expect((await bob.client.request(`/api/v1/members/${alice.userId}`, { method: "DELETE" })).status).toBe(404);
  });
});

describe("roles inside one organization", () => {
  let member: Registered;
  let memberDocId: string;

  beforeAll(async () => {
    member = await register("mallory");
    await joinByInvitation(alice.client, member);
    member.client.organizationId = alice.organizationId; // now a real membership, so the header is honoured
  });

  it("a member sees the organization's documents and can ask about them", async () => {
    const me = await member.client.getJson("/api/v1/me");
    expect(me).toMatchObject({ role: "member", organization: { id: alice.organizationId }, capabilities: { manageMembers: false, deleteAnyDocument: false } });
    expect((await member.client.getJson("/api/v1/documents")).documents.map((d: any) => d.id)).toContain(handbookId);
    const { events } = await member.client.ask("Priority 1 tickets receive a first response within how many minutes during business hours?");
    expect(events.at(-1).sources[0].documentId).toBe(handbookId);
  });

  it("a member cannot read a colleague's conversation", async () => {
    expect((await member.client.get(`/api/v1/conversations/${aliceConversationId}`)).status).toBe(404);
    expect((await member.client.getJson("/api/v1/conversations")).conversations.some((c: any) => c.id === aliceConversationId)).toBe(false);
  });

  it("a member cannot move a colleague's document to another project (the same rule as delete)", async () => {
    const created = await alice.client.post("/api/v1/projects", { name: "Elsewhere" });
    expect(created.status).toBe(201);
    const projectId = (await created.json()).project.id;
    expect((await member.client.post(`/api/v1/documents/${handbookId}/move`, { projectId })).status).toBe(403);
    const audit = await ownerQuery("select outcome from audit_events where action = 'document.move' and actor_user_id = $1", [member.userId]);
    expect(audit).toEqual([{ outcome: "denied" }]);
    expect((await alice.client.getJson(`/api/v1/documents/${handbookId}`)).document.id).toBe(handbookId); // still in its project
    expect((await alice.client.request(`/api/v1/projects/${projectId}`, { method: "DELETE" })).status).toBe(200);
  });

  it("a member can delete their own upload but not someone else's", async () => {
    const upload = await member.client.upload("member-notes.txt", new TextEncoder().encode("The stationery cupboard is restocked every second Monday."));
    memberDocId = (await upload.json()).document.id;
    await waitForDocument(member.client, memberDocId);
    const denied = await member.client.request(`/api/v1/documents/${handbookId}`, { method: "DELETE" });
    expect(denied.status).toBe(403);
    expect((await member.client.request(`/api/v1/documents/${memberDocId}`, { method: "DELETE" })).status).toBe(200);
    const audit = await ownerQuery("select outcome from audit_events where action = 'document.delete' and actor_user_id = $1", [member.userId]);
    expect(audit).toEqual([{ outcome: "denied" }]);
  });

  it("a member cannot manage members; an admin can, but not owners; the last owner stays", async () => {
    expect((await member.client.post("/api/v1/invitations", { email: bob.email, role: "member", locale: "en" })).status).toBe(403);
    expect((await member.client.get("/api/v1/invitations")).status).toBe(403);
    expect((await member.client.request(`/api/v1/members/${alice.userId}`, { method: "PATCH", json: { role: "member" } })).status).toBe(403);

    expect((await alice.client.request(`/api/v1/members/${member.userId}`, { method: "PATCH", json: { role: "admin" } })).status).toBe(200);
    expect((await member.client.getJson("/api/v1/me")).capabilities).toMatchObject({ manageMembers: true, deleteAnyDocument: true });
    expect((await member.client.request(`/api/v1/members/${alice.userId}`, { method: "PATCH", json: { role: "member" } })).status).toBe(403);
    expect((await member.client.request(`/api/v1/members/${alice.userId}`, { method: "DELETE" })).status).toBe(403);
    expect((await member.client.request(`/api/v1/members/${member.userId}`, { method: "PATCH", json: { role: "owner" } })).status).toBe(403);

    expect((await alice.client.request(`/api/v1/members/${alice.userId}`, { method: "PATCH", json: { role: "admin" } })).status).toBe(409);
    expect((await alice.client.request(`/api/v1/members/${alice.userId}`, { method: "DELETE" })).status).toBe(409);
  });

  it("a removed member loses access immediately", async () => {
    expect((await alice.client.request(`/api/v1/members/${member.userId}`, { method: "DELETE" })).status).toBe(200);
    const me = await member.client.getJson("/api/v1/me");
    expect(me.organization.id).toBe(member.organizationId); // back to their own organization
    expect((await member.client.get(`/api/v1/documents/${handbookId}`)).status).toBe(404);
  });
});

describe("invitations", () => {
  const invite = (email: string, role = "member", locale = "en") => alice.client.post("/api/v1/invitations", { email, role, locale });
  const accept = (client: Client, body: Record<string, unknown>) => client.post("/api/v1/invitations/accept", body);
  const lookup = (client: Client, token: string) => client.post("/api/v1/invitations/lookup", { token });

  it("nobody is added to an organization directly any more", async () => {
    expect((await alice.client.post("/api/v1/members", { email: bob.email, role: "member" })).status).toBe(405);
  });

  it("a person with an account joins only after signing in to it and accepting", async () => {
    const carol = await register("carol");
    expect((await invite(carol.email.toUpperCase(), "admin")).status).toBe(201);
    const link = await lastLink(carol.email, "invitation");
    expect(link.startsWith(`${BASE}/en/invite?token=`)).toBe(true);
    const token = await invitationToken(carol.email);
    // Only the hash of the token is stored.
    expect(await ownerQuery("select 1 from invitations where token_hash = $1", [token])).toEqual([]);
    expect((await alice.client.getJson("/api/v1/members")).members.some((m: any) => m.userId === carol.userId)).toBe(false);

    const anonymous = new Client();
    expect((await (await lookup(anonymous, token)).json()).invitation).toMatchObject({ email: carol.email, role: "admin", hasAccount: true, session: "none" });
    expect((await (await lookup(bob.client, token)).json()).invitation.session).toBe("other");
    expect((await (await lookup(carol.client, token)).json()).invitation.session).toBe("match");
    expect((await accept(anonymous, { token })).status).toBe(401);
    // The link alone, or a new password, does not take over the invited account.
    expect((await accept(anonymous, { token, name: "Intruder", password: PASSWORD })).status).toBe(401);
    expect((await accept(bob.client, { token })).status).toBe(403);

    const accepted = await accept(carol.client, { token });
    expect(accepted.status).toBe(201);
    expect((await accepted.json()).accepted).toMatchObject({ organizationId: alice.organizationId, newAccount: false });
    carol.client.organizationId = alice.organizationId;
    expect(await carol.client.getJson("/api/v1/me")).toMatchObject({ role: "admin", organization: { id: alice.organizationId } });
    expect((await carol.client.getJson("/api/v1/me")).organizations).toHaveLength(2); // their own organization stays

    expect((await accept(carol.client, { token })).status).toBe(404); // a link works once
    expect((await lookup(anonymous, token)).status).toBe(404);
    expect((await invite(carol.email)).status).toBe(409); // already a member
    const audit = await ownerQuery("select action from audit_events where organization_id = $1 and action like 'invitation.%' order by created_at", [alice.organizationId], { organizationId: alice.organizationId });
    expect(audit.map((row) => row.action)).toEqual(expect.arrayContaining(["invitation.created", "invitation.accepted"]));
  });

  it("a person without an account creates one from the link, for the invited address only, with no organization of their own", async () => {
    const email = `dana-${Date.now()}@example.test`;
    expect((await invite(email, "member", "he")).status).toBe(201);
    const message = (await outbox()).filter((m) => m.to === email && m.kind === "invitation").at(-1)!;
    expect(message.subject).toMatch(/הזמנה/);
    expect(message.text).toContain("/he/invite?token=");
    const token = await invitationToken(email);

    const dana = new Client();
    expect((await (await lookup(dana, token)).json()).invitation).toMatchObject({ email, hasAccount: false, session: "none" });
    expect((await accept(dana, { token })).status).toBe(422);
    expect((await accept(dana, { token, name: "Dana", password: "short" })).status).toBe(422);
    // An address in the body is ignored: the account is for the invited address.
    const accepted = await accept(dana, { token, name: "Dana", password: PASSWORD, email: "someone-else@example.test" });
    expect(accepted.status).toBe(201);
    expect((await accepted.json()).accepted).toMatchObject({ email, newAccount: true });
    expect(await ownerQuery("select email from users where email = 'someone-else@example.test'")).toEqual([]);

    expect((await dana.post("/api/auth/sign-in/email", { email, password: PASSWORD })).ok).toBe(true); // no separate confirmation email
    const me = await dana.getJson("/api/v1/me");
    expect(me).toMatchObject({ role: "member", organization: { id: alice.organizationId }, user: { email, locale: "he" } });
    expect(me.organizations).toHaveLength(1);
    expect((await dana.getJson("/api/v1/documents")).documents.map((d: any) => d.id)).toContain(handbookId);
  });

  it("lists pending invitations to managers only, and a revoked or replaced link stops working", async () => {
    const email = `erin-${Date.now()}@example.test`;
    expect((await invite(email)).status).toBe(201);
    const first = await invitationToken(email);
    expect((await invite(email)).status).toBe(201); // invited again: a new link
    const second = await invitationToken(email);
    expect(second).not.toBe(first);
    expect((await lookup(new Client(), first)).status).toBe(404);

    const pending = (await alice.client.getJson("/api/v1/invitations")).invitations.filter((i: any) => i.email === email);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ role: "member", expired: false });
    expect(JSON.stringify(pending)).not.toMatch(/token/i);
    const days = (Date.parse(pending[0].expiresAt) - Date.now()) / (24 * 3600 * 1000);
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);

    expect((await bob.client.getJson("/api/v1/invitations")).invitations).toEqual([]);
    expect((await bob.client.request(`/api/v1/invitations/${pending[0].id}`, { method: "DELETE" })).status).toBe(404);
    expect((await alice.client.request(`/api/v1/invitations/${pending[0].id}`, { method: "DELETE" })).status).toBe(200);
    expect((await accept(new Client(), { token: second, name: "Erin", password: PASSWORD })).status).toBe(404);
    expect(await ownerQuery("select 1 from users where email = $1", [email])).toEqual([]);
  });

  it("refuses an expired invitation and malformed requests", async () => {
    const email = `finn-${Date.now()}@example.test`;
    expect((await invite(email)).status).toBe(201);
    const token = await invitationToken(email);
    await ownerQuery("update invitations set expires_at = now() - interval '1 minute' where email = $1", [email]);
    expect((await accept(new Client(), { token, name: "Finn", password: PASSWORD })).status).toBe(404);
    expect((await alice.client.getJson("/api/v1/invitations")).invitations.find((i: any) => i.email === email)).toMatchObject({ expired: true });

    expect((await invite("not-an-address")).status).toBe(422);
    expect((await invite(email, "owner")).status).toBe(422);
    expect((await new Client().post("/api/v1/invitations", { email, role: "member", locale: "en" })).status).toBe(401);
    expect((await lookup(new Client(), "x".repeat(43))).status).toBe(404);
  });
});

describe("limits and leads", () => {
  it("rate-limits questions per user and says when to retry", async () => {
    const user = await register("frank");
    const statuses: number[] = [];
    let retryAfter: string | null = null;
    for (let i = 0; i < 10; i++) {
      const response = await user.client.post("/api/v1/chat", { question: `question ${i}`, locale: "en" });
      await response.text();
      statuses.push(response.status);
      if (response.status === 429) retryAfter = response.headers.get("retry-after");
    }
    expect(statuses.filter((s) => s === 200)).toHaveLength(8);
    expect(statuses.slice(8)).toEqual([429, 429]);
    expect(Number(retryAfter)).toBeGreaterThan(0);
  });

  it("stores contact leads in PostgreSQL", async () => {
    const email = `lead-${Date.now()}@example.test`;
    const response = await new Client().post("/api/contact", { name: "Dana", email, company: "", message: "We need this.", locale: "he" });
    expect(response.status).toBe(201);
    const rows = await ownerQuery("select name, locale, status, request_id from contact_leads where email = $1", [email]);
    expect(rows).toEqual([{ name: "Dana", locale: "he", status: "new", request_id: response.headers.get("x-request-id") }]);
  });
});

describe("deletion over HTTP", () => {
  it("removes the document everywhere and tombstones the old citation", async () => {
    expect((await alice.client.request(`/api/v1/documents/${handbookId}`, { method: "DELETE" })).status).toBe(200);
    expect((await alice.client.get(`/api/v1/documents/${handbookId}`)).status).toBe(404);
    expect((await alice.client.get(`/api/v1/documents/${handbookId}/file`)).status).toBe(404);
    const { events } = await alice.client.ask("Priority 1 tickets receive a first response within how many minutes during business hours?");
    expect(JSON.stringify(events)).not.toContain(handbookId);
    const thread = await alice.client.getJson(`/api/v1/conversations/${aliceConversationId}`);
    expect(thread.messages[1].citations[0]).toMatchObject({ sourceState: "removed", excerpt: null, documentId: null, documentTitle: "Customer support handbook" });
    const left = await ownerQuery("select (select count(*) from document_chunks where document_id = $1)::int as chunks, (select count(*) from chunk_embeddings where document_id = $1)::int as vectors", [handbookId], { organizationId: alice.organizationId });
    expect(left[0]).toEqual({ chunks: 0, vectors: 0 });
  });
});

/**
 * The public demo: anonymous, read-only, and confined to the demo organization
 * (seeded by scripts/seed-demo.mts with the twelve fictional Northstar files).
 * scripts/http-tests.sh sets 3 questions per session, 6 per address per minute
 * and 14 answered questions per day.
 */
describe("public demo", () => {
  const P1 = "Priority 1 tickets receive a first response within how many minutes during business hours?";
  const visit = async () => {
    const client = new Client();
    const response = await client.get("/api/v1/demo");
    return { client, response, status: await response.clone().json() };
  };
  const askDemo = async (client: Client, question: string, conversationId?: string) => {
    const response = await client.post("/api/v1/demo/chat", { question, locale: "en", conversationId });
    if (!response.headers.get("content-type")?.includes("text/event-stream")) return { response, events: [] as any[], body: await response.json() };
    const events = (await response.text()).split("\n\n").filter((b) => b.startsWith("data: ")).map((b) => JSON.parse(b.slice(6)));
    return { response, events, body: null as any };
  };
  let demoDocumentId: string;
  let demoConversationId: string;
  let firstVisitor: Client;

  it("starts an anonymous session and lists only the demo documents", async () => {
    const { client, response, status } = await visit();
    firstVisitor = client;
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie().join(";")).toMatch(/hks_demo=[^;]+;.*HttpOnly.*SameSite=Lax/i);
    expect(status).toMatchObject({ available: true, me: { organization: { kind: "demo" }, capabilities: { upload: false, deleteAnyDocument: false, manageMembers: false } } });
    expect(status.documents).toHaveLength(12);
    expect(status.documents.map((d: any) => d.id)).not.toContain(handbookId);
    expect(status.documents.some((d: any) => d.title === "מדריך תמיכת לקוחות")).toBe(true);
    expect(JSON.stringify(status)).not.toMatch(/storageKey|org\/[0-9a-f-]{36}\/doc/);
    demoDocumentId = status.documents.find((d: any) => d.title === "Customer support handbook").id;
  });

  it("answers from the demo documents with citations, and only the same visitor can read the conversation", async () => {
    const { response, events } = await askDemo(firstVisitor, P1);
    expect(response.status).toBe(200);
    expect(events[0]).toMatchObject({ type: "start", pipelineMode: "sample" });
    const done = events.at(-1);
    expect(done).toMatchObject({ type: "done", status: "complete", answerStatus: "answered" });
    expect(done.sources.some((s: any) => s.documentId === demoDocumentId && s.pageNumber === 7)).toBe(true);
    expect(JSON.stringify(events)).not.toContain(handbookId); // Alice's private copy of the same file
    demoConversationId = events[0].conversationId;

    expect((await firstVisitor.get(`/api/v1/demo/conversations/${demoConversationId}`)).status).toBe(200);
    expect((await firstVisitor.get(`/api/v1/demo/documents/${demoDocumentId}/content?page=7`)).status).toBe(200);
    const image = await firstVisitor.get(`/api/v1/demo/documents/${demoDocumentId}/pages/7`);
    expect(image.headers.get("content-type")).toBe("image/png");
    const demoPage = await firstVisitor.getJson(`/api/v1/demo/documents/${demoDocumentId}/content?page=7`);
    const demoMarks = await firstVisitor.getJson(`/api/v1/demo/documents/${demoDocumentId}/pages/7/highlight?chunk=${demoPage.chunks[0].id}`);
    expect(demoMarks.rects.length).toBeGreaterThan(0);

    const other = (await visit()).client;
    expect((await other.get(`/api/v1/demo/conversations/${demoConversationId}`)).status).toBe(404);
    expect((await askDemo(other, "And for Priority 2?", demoConversationId)).events).toEqual([{ type: "error", code: "not_found", messageId: null }]);
    expect((await firstVisitor.getJson(`/api/v1/demo/conversations/${demoConversationId}`)).messages).toHaveLength(2);
  });

  it("refuses a missing or forged demo session", async () => {
    const none = new Client();
    expect((await none.post("/api/v1/demo/chat", { question: P1, locale: "en" })).status).toBe(401);
    const forged = new Client();
    forged.setCookies(new Map([["hks_demo", `${"A".repeat(24)}.${"B".repeat(43)}`]]));
    expect((await forged.post("/api/v1/demo/chat", { question: P1, locale: "en" })).status).toBe(401);
    expect((await forged.get(`/api/v1/demo/conversations/${demoConversationId}`)).status).toBe(401);
    // Someone else's session id with a signature that does not match it.
    const [id] = firstVisitor.rawCookies().get("hks_demo")!.split(".");
    forged.setCookies(new Map([["hks_demo", `${id}.${"B".repeat(43)}`]]));
    expect((await forged.get(`/api/v1/demo/conversations/${demoConversationId}`)).status).toBe(401);
  });

  it("is read-only: no upload, delete, retry or original-file download", async () => {
    const form = new FormData();
    form.append("file", new File([new TextEncoder().encode("hello")], "note.txt"));
    for (const [method, path, body] of [
      ["POST", "/api/v1/demo/documents", form],
      ["DELETE", `/api/v1/demo/documents/${demoDocumentId}`, undefined],
      ["POST", `/api/v1/demo/documents/${demoDocumentId}/retry`, undefined],
      ["GET", `/api/v1/demo/documents/${demoDocumentId}/file`, undefined],
      ["DELETE", `/api/v1/demo/conversations/${demoConversationId}`, undefined],
    ] as const) {
      const response = await firstVisitor.request(path, { method, body });
      // No such routes exist. (Next.js answers 409 to a multipart POST on an unknown path: it looks for a server action.)
      expect([404, 405, 409], `${method} ${path}`).toContain(response.status);
    }
    const after = await firstVisitor.getJson("/api/v1/demo");
    expect(after.documents).toHaveLength(12);
  });

  it("a demo session opens nothing in the application API", async () => {
    for (const path of ["/api/v1/me", "/api/v1/documents", `/api/v1/documents/${handbookId}`, `/api/v1/documents/${demoDocumentId}`, "/api/v1/conversations", "/api/v1/usage", "/api/v1/members"]) {
      expect((await firstVisitor.get(path)).status, path).toBe(401);
    }
    expect((await firstVisitor.post("/api/v1/chat", { question: P1, locale: "en" })).status).toBe(401);
  });

  it("the demo cannot reach a customer's documents or conversations, whatever ids are sent", async () => {
    expect((await firstVisitor.get(`/api/v1/demo/documents/${handbookId}/content`)).status).toBe(404);
    expect((await firstVisitor.get(`/api/v1/demo/documents/${handbookId}/pages/1`)).status).toBe(404);
    expect((await firstVisitor.get(`/api/v1/demo/conversations/${aliceConversationId}`)).status).toBe(404);
    firstVisitor.organizationId = alice.organizationId; // the header the app honours for members
    const status = await firstVisitor.getJson("/api/v1/demo");
    expect(status.documents.map((d: any) => d.id)).not.toContain(handbookId);
    expect((await firstVisitor.get(`/api/v1/demo/documents/${handbookId}/content`)).status).toBe(404);
    firstVisitor.organizationId = null;

    // A document that exists only in a customer's organization is never retrieved for the demo.
    const carol = await register("carol");
    const secret = new TextEncoder().encode("Project Heliotrope budget memo.\n\nThe Heliotrope launch budget is 73,400 dollars and the code word is marzipan-osprey.");
    const upload = await carol.client.upload("heliotrope-memo.txt", secret);
    const secretId = (await upload.json()).document.id;
    expect((await waitForDocument(carol.client, secretId)).status).toBe("ready");
    const own = await carol.client.ask("What is the Heliotrope launch budget and the code word?");
    expect(own.events.at(-1)).toMatchObject({ answerStatus: "answered" });
    const visitor = (await visit()).client;
    const leaked = await askDemo(visitor, "What is the Heliotrope launch budget and the code word?");
    expect(JSON.stringify(leaked.events)).not.toMatch(/marzipan|73,400/);
    expect(JSON.stringify(leaked.events)).not.toContain(secretId);
  });

  it("a signed-in customer cannot see, cite, change or delete demo documents", async () => {
    expect((await bob.client.getJson("/api/v1/documents")).documents.map((d: any) => d.id)).not.toContain(demoDocumentId);
    expect((await bob.client.get(`/api/v1/documents/${demoDocumentId}`)).status).toBe(404);
    expect((await bob.client.get(`/api/v1/documents/${demoDocumentId}/file`)).status).toBe(404);
    expect((await bob.client.request(`/api/v1/documents/${demoDocumentId}`, { method: "DELETE" })).status).toBe(404);
    expect((await bob.client.get(`/api/v1/conversations/${demoConversationId}`)).status).toBe(404);
    const demoOrganization = (await ownerQuery("SELECT id FROM organizations WHERE kind = 'demo'"))[0].id;
    bob.client.organizationId = demoOrganization;
    // The header is honoured only for organizations the user belongs to; here it changes nothing.
    expect((await bob.client.getJson("/api/v1/documents")).documents.map((d: any) => d.id)).not.toContain(demoDocumentId);
    expect((await bob.client.get(`/api/v1/documents/${demoDocumentId}`)).status).toBe(404);
    bob.client.organizationId = null;
    expect((await ownerQuery("SELECT count(*)::int AS n FROM memberships WHERE organization_id = $1", [demoOrganization]))[0].n).toBe(0);
  });

  it("limits questions per visitor session, then per client address", async () => {
    const { client } = await visit();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await askDemo(client, `${P1} (${i})`)).response.status);
    expect(statuses).toEqual([200, 200, 200, 429]);
    const refused = await askDemo(client, P1);
    expect(refused.body.error.code).toBe("budget_exceeded");

    // A fresh session from the same address does not reset the per-address limit (6 per minute, 5 used).
    client.clearCookies();
    await client.get("/api/v1/demo");
    expect((await askDemo(client, P1)).response.status).toBe(200);
    const limited = await askDemo(client, P1);
    expect(limited.response.status).toBe(429);
    expect(limited.body.error.code).toBe("rate_limited");
    expect(Number(limited.response.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("stops answering for everyone once the demo's daily cap is reached", async () => {
    let capped: any = null;
    for (let i = 0; i < 20 && !capped; i++) {
      const { client } = await visit(); // a new visitor from a new address each time
      const result = await askDemo(client, P1);
      if (result.response.status !== 200) capped = result;
    }
    expect(capped?.response.status).toBe(429);
    expect(capped.body.error).toMatchObject({ code: "budget_exceeded" });
    const demoOrganization = (await ownerQuery("SELECT id FROM organizations WHERE kind = 'demo'"))[0].id;
    const answered = (await ownerQuery("SELECT count(*)::int AS n FROM usage_events WHERE organization_id = $1 AND kind = 'chat_completion'", [demoOrganization], { organizationId: demoOrganization }))[0].n;
    expect(answered).toBe(14);
  });
});
