import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BASE, Client, joinByInvitation, lastLink, ownerQuery, PASSWORD, register, waitForDocument } from "./client.ts";

/** Deleting an account, over real HTTP against a running server (see scripts/http-tests.sh). */

const here = path.dirname(fileURLToPath(import.meta.url));
const sample = (name: string) => readFile(path.join(here, "..", "..", "..", "..", "samples", "northstar", "en", name));
const storedFiles = (organizationId: string) =>
  readdir(path.join(process.env.HTTP_TEST_WORK!, "storage", "org", organizationId, "doc")).catch(() => [] as string[]);
const remove = (client: Client, json: unknown, init: { origin?: string | null } = {}) => client.request("/api/v1/account", { method: "DELETE", json, ...init });
const users = async (email: string) => (await ownerQuery("select count(*)::int as n from users where email = $1", [email]))[0].n as number;

describe("deleting an account", () => {
  it("shows what will go, needs the password, then removes everything and ends every session", async () => {
    const dana = await register("delete-me");
    const upload = await dana.client.upload("customer-support-handbook.pdf", await sample("customer-support-handbook.pdf"));
    const documentId = (await upload.json()).document.id as string;
    expect((await waitForDocument(dana.client, documentId)).status).toBe("ready");
    expect((await dana.client.ask("What is the first response time for Priority 1?")).events.at(-1)?.type).toBe("done");
    expect(await storedFiles(dana.organizationId)).toHaveLength(1);
    const phone = new Client();
    await phone.post("/api/auth/sign-in/email", { email: dana.email, password: PASSWORD });
    const cookies = dana.client.rawCookies();

    const preview = await dana.client.getJson("/api/v1/account");
    expect(preview).toEqual({ email: dana.email, organizations: [{ id: dana.organizationId, name: "delete-me", outcome: "delete", documentCount: 1 }] });

    const organizationIds = [dana.organizationId];
    expect((await remove(dana.client, { password: "definitely wrong password", organizationIds })).status).toBe(403);
    expect((await remove(dana.client, { organizationIds })).status).toBe(422);
    expect((await remove(dana.client, { password: PASSWORD, organizationIds: [] })).status).toBe(409);
    expect((await remove(dana.client, { password: PASSWORD, organizationIds }, { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await dana.client.get("/api/v1/me")).status).toBe(200);
    expect(await users(dana.email)).toBe(1);

    const deleted = await remove(dana.client, { password: PASSWORD, organizationIds });
    expect(deleted.status).toBe(200);
    expect([...dana.client.rawCookies().keys()].some((name) => name.includes("session_token"))).toBe(false);
    dana.client.setCookies(cookies);
    expect((await dana.client.get("/api/v1/me")).status).toBe(401);
    expect((await phone.get("/api/v1/me")).status).toBe(401);
    expect((await new Client().post("/api/auth/sign-in/email", { email: dana.email, password: PASSWORD })).status).toBe(401);

    expect(await users(dana.email)).toBe(0);
    expect(await ownerQuery("select id from organizations where id = $1", [dana.organizationId])).toEqual([]);
    for (const table of ["documents", "document_chunks", "chunk_embeddings", "conversations", "messages", "citations", "ai_budget_days"]) {
      const [row] = await ownerQuery(`select count(*)::int as n from ${table} where organization_id = $1`, [dana.organizationId], { organizationId: dana.organizationId });
      expect(row.n, table).toBe(0);
    }
    expect(await storedFiles(dana.organizationId)).toEqual([]);
    const audit = await ownerQuery("select action, outcome from audit_events where actor_user_id = $1 and action like '%.deleted' order by created_at", [dana.userId]);
    expect(audit).toContainEqual({ action: "account.deleted", outcome: "denied" });
    expect(audit).toContainEqual({ action: "account.deleted", outcome: "success" });
  });

  it("asks a sole owner with a team to hand over first; a member can go and the documents stay", async () => {
    const owner = await register("team-owner");
    const guest = await register("team-guest");
    await joinByInvitation(owner.client, guest);
    guest.client.organizationId = owner.organizationId;
    const upload = await guest.client.upload("refund-policy.md", new TextEncoder().encode("# Refunds\n\nRefunds are paid within 14 days of the request.\n"));
    const documentId = (await upload.json()).document.id as string;
    await waitForDocument(owner.client, documentId);

    expect((await owner.client.getJson("/api/v1/account")).organizations).toMatchObject([{ id: owner.organizationId, outcome: "blocked" }]);
    expect((await remove(owner.client, { password: PASSWORD, organizationIds: [owner.organizationId] })).status).toBe(409);

    const effects = (await guest.client.getJson("/api/v1/account")).organizations as { id: string; outcome: string }[];
    expect(Object.fromEntries(effects.map((e) => [e.id, e.outcome]))).toEqual({ [guest.organizationId]: "delete", [owner.organizationId]: "leave" });
    // Nobody can name another organization to have it deleted with their account.
    expect((await remove(guest.client, { password: PASSWORD, organizationIds: [guest.organizationId, owner.organizationId] })).status).toBe(200);

    expect((await owner.client.getJson(`/api/v1/documents/${documentId}`)).document.status).toBe("ready");
    expect((await owner.client.getJson("/api/v1/members")).members).toHaveLength(1);
    expect((await owner.client.getJson("/api/v1/account")).organizations).toMatchObject([{ outcome: "delete" }]);
  });

  it("works for a person who no longer belongs to any organization", async () => {
    const user = await register("no-org");
    await ownerQuery("delete from memberships where user_id = $1", [user.userId]);
    expect((await user.client.get("/api/v1/me")).status).toBe(403);
    expect(await user.client.getJson("/api/v1/account")).toEqual({ email: user.email, organizations: [] });
    expect((await remove(user.client, { password: PASSWORD, organizationIds: [] })).status).toBe(200);
    expect(await users(user.email)).toBe(0);
  });

  it("refuses without a session, and limits password guesses", async () => {
    expect((await new Client().get("/api/v1/account")).status).toBe(401);
    expect((await remove(new Client(), { password: PASSWORD, organizationIds: [] })).status).toBe(401);
    const user = await register("guessed");
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await remove(user.client, { password: `guess number ${i} wrong`, organizationIds: [] })).status);
    expect(statuses).toEqual([403, 403, 403, 403, 403, 429]);
    expect((await remove(user.client, { password: PASSWORD, organizationIds: [user.organizationId] })).status).toBe(429);
    expect(await users(user.email)).toBe(1);
  });

  it("a reset link requested before the deletion does not work after it", async () => {
    const user = await register("reset-then-delete");
    await new Client().post("/api/auth/request-password-reset", { email: user.email, redirectTo: "/en/reset-password" });
    const link = new URL(await lastLink(user.email, "reset_password"));
    const token = link.searchParams.get("token") ?? link.pathname.split("/").at(-1)!;
    expect((await remove(user.client, { password: PASSWORD, organizationIds: [user.organizationId] })).status).toBe(200);
    expect((await new Client().post("/api/auth/reset-password", { token, newPassword: `${PASSWORD} again` })).ok).toBe(false);
    expect(await users(user.email)).toBe(0);
  });

  it("deleting while a document is still being processed leaves no file and no rows", async () => {
    const user = await register("mid-upload");
    await user.client.upload("customer-support-handbook.pdf", await sample("customer-support-handbook.pdf"));
    expect((await remove(user.client, { password: PASSWORD, organizationIds: [user.organizationId] })).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 3000)); // the worker finds the document gone
    const [row] = await ownerQuery("select count(*)::int as n from documents where organization_id = $1", [user.organizationId], { organizationId: user.organizationId });
    expect(row.n).toBe(0);
    expect(await storedFiles(user.organizationId)).toEqual([]);
  });

  it("has a screen in both languages, for signed-in people only, and says so after the deletion", async () => {
    const user = await register("screen");
    for (const [locale, title, gone] of [["en", "Account", "Your account was deleted."], ["he", "חשבון", "החשבון שלכם נמחק."]] as const) {
      const page = await user.client.get(`/${locale}/app/account`);
      expect(page.status).toBe(200);
      const html = await page.text();
      expect(html).toMatch(new RegExp(`<h1[^>]*>${title}</h1>`));
      expect(html).toContain(`href="/${locale}/app/account"`);
      expect((await new Client().get(`/${locale}/app/account`)).headers.get("location")).toContain(`/${locale}/sign-in`);
      expect(await (await fetch(`${BASE}/${locale}/sign-in?account=deleted`)).text()).toMatch(new RegExp(`<p role="status"[^>]*>${gone}`));
      expect(await (await fetch(`${BASE}/${locale}/sign-in`)).text()).not.toMatch(new RegExp(`<p role="status"[^>]*>${gone}`));
    }
  });
});
