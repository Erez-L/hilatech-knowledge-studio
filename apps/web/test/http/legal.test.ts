import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Client, confirmSignUp, invitationToken, joinByInvitation, ownerQuery, PASSWORD, register, startSignUp } from "./client.ts";

/** Terms, privacy policy and their acceptance. The second server of scripts/http-tests.sh has them switched on. */

const LEGAL = process.env.HTTP_TEST_LEGAL_URL!;
const VERSION = "test-1";
const address = (name: string) => `${name}-${randomUUID()}@example.test`;
const acceptances = (email: string) =>
  ownerQuery(
    "select a.version, a.locale, a.source, char_length(a.document_hash) as hash, a.accepted_at from legal_acceptances a join users u on u.id = a.user_id where u.email = $1",
    [email],
  );
const signIn = async (email: string, base?: string) => {
  const client = new Client(base);
  expect((await client.post("/api/auth/sign-in/email", { email, password: PASSWORD })).status).toBe(200);
  return client;
};

describe("terms and privacy policy, switched off (the default)", () => {
  it("has no pages, asks for nothing and records nothing", async () => {
    const visitor = new Client();
    for (const page of ["/he/terms", "/en/privacy"]) expect((await visitor.get(page)).status).toBe(404);
    expect(await visitor.getJson("/api/v1/legal")).toEqual({ version: null });
    expect(await (await visitor.get("/en/sign-up")).text()).not.toContain('name="legal"');
    const { client, email } = await register("no-terms");
    expect((await client.get("/api/v1/conversations")).status).toBe(200);
    expect(await acceptances(email)).toEqual([]);
  });
});

describe("terms and privacy policy, switched on", () => {
  it("shows both texts in both languages and offers the box, not ticked", async () => {
    const visitor = new Client(LEGAL);
    const terms = await visitor.get("/he/terms");
    expect(terms.status).toBe(200);
    expect(await terms.text()).toContain("<strong");
    const privacy = await (await visitor.get("/en/privacy")).text();
    expect(privacy).toContain("30 יום");
    expect(privacy).toContain("The Hebrew text is the binding one");
    expect(await visitor.getJson("/api/v1/legal")).toEqual({ version: VERSION });
    const form = await (await visitor.get("/en/sign-up")).text();
    const box = form.match(/<input[^>]*name="legal"[^>]*>/)?.[0];
    expect(box).toBeTruthy();
    expect(box).not.toContain("checked");
    expect((await visitor.get("/api/health")).status).toBe(200);
  });

  it("opens an account only with the current version, and records who, when and which version", async () => {
    const client = new Client(LEGAL);
    const email = address("accepts");
    for (const legalVersion of [undefined, "older"]) {
      const refused = await startSignUp(client, { name: "Dana", email, legalVersion });
      expect(refused.status).toBe(403);
      expect((await refused.json()).error.code).toBe("legal_acceptance_required");
    }
    const before = Date.now();
    expect((await startSignUp(client, { name: "Dana", email, locale: "he", legalVersion: VERSION })).status).toBe(202);
    const ticked = Date.now();
    expect((await confirmSignUp(client, email)).status).toBe(201);
    const [row, ...more] = await acceptances(email);
    expect(more).toEqual([]);
    expect(row).toMatchObject({ version: VERSION, locale: "he", source: "sign_up", hash: 64 });
    const at = new Date(row.accepted_at).getTime();
    expect(at).toBeGreaterThanOrEqual(before - 1000);
    expect(at).toBeLessThanOrEqual(ticked + 1000);
    expect((await (await signIn(email, LEGAL)).get("/api/v1/conversations")).status).toBe(200);
  });

  it("asks a person who joins through an invitation", async () => {
    const owner = await register("terms-inviter");
    const email = address("terms-guest");
    expect((await owner.client.post("/api/v1/invitations", { email, role: "member", locale: "en" })).status).toBe(201);
    const token = await invitationToken(email);
    const guest = new Client(LEGAL);
    const accept = (extra: object) => guest.post("/api/v1/invitations/accept", { token, name: "Guest", password: PASSWORD, ...extra });
    expect((await accept({})).status).toBe(403);
    expect(await ownerQuery("select id from users where email = $1", [email])).toEqual([]);
    expect((await accept({ legalVersion: VERSION, locale: "he" })).status).toBe(201);
    expect(await acceptances(email)).toMatchObject([{ version: VERSION, source: "invitation", locale: "he" }]);
  });

  it("lets a sole owner who does not accept hand the organization over and leave", async () => {
    const owner = await register("terms-refuser");
    const heir = await register("terms-heir");
    await joinByInvitation(owner.client, heir);
    const client = await signIn(owner.email, LEGAL);
    const remove = (organizationIds: string[]) => client.request("/api/v1/account", { method: "DELETE", json: { password: PASSWORD, organizationIds } });
    expect((await remove([])).status).toBe(409);
    expect((await client.getJson("/api/v1/members")).members).toHaveLength(2);
    expect((await client.get("/api/v1/invitations")).status).toBe(200);
    expect((await client.post("/api/v1/invitations", { email: address("nobody"), role: "member", locale: "en" })).status).toBe(403);
    expect(await (await client.get("/en/app/team")).text()).not.toContain('name="legal"');
    expect((await client.request(`/api/v1/members/${heir.userId}`, { method: "PATCH", json: { role: "owner" } })).status).toBe(200);
    expect((await remove([])).status).toBe(200);
    expect(await acceptances(owner.email)).toEqual([]);
  });

  it("stops an earlier account at the texts until it accepts; its own account can still be deleted", async () => {
    const { email, organizationId } = await register("from-before");
    const client = await signIn(email, LEGAL);
    for (const path of ["/api/v1/conversations", "/api/v1/documents", "/api/v1/projects"]) {
      const response = await client.get(path);
      expect(response.status, path).toBe(403);
      expect((await response.json()).error.code).toBe("legal_acceptance_required");
    }
    expect((await client.post("/api/v1/chat", { question: "Hello?", locale: "en" })).status).toBe(403);
    expect((await client.get("/api/v1/me")).status).toBe(200);
    expect((await client.getJson("/api/v1/account")).organizations).toHaveLength(1);
    const page = await (await client.get("/en/app")).text();
    expect(page).toContain('name="legal"');

    expect((await new Client(LEGAL).post("/api/v1/account/legal-acceptance", { legalVersion: VERSION, locale: "en" })).status).toBe(401);
    expect((await client.post("/api/v1/account/legal-acceptance", { legalVersion: "older", locale: "en" })).status).toBe(403);
    for (let i = 0; i < 2; i += 1) expect((await client.post("/api/v1/account/legal-acceptance", { legalVersion: VERSION, locale: "en" })).status).toBe(200);
    expect(await acceptances(email)).toMatchObject([{ version: VERSION, source: "sign_in" }]);
    expect((await client.get("/api/v1/conversations")).status).toBe(200);
    expect(await (await client.get("/en/app")).text()).not.toContain('name="legal"');

    // The record goes with the account.
    const deleted = await client.request("/api/v1/account", { method: "DELETE", json: { password: PASSWORD, organizationIds: [organizationId] } });
    expect(deleted.status).toBe(200);
    expect(await acceptances(email)).toEqual([]);
  });
});
