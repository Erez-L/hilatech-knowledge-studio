import { beforeAll, describe, expect, it } from "vitest";
import { BASE, Client, ownerQuery, PASSWORD, register } from "./client.ts";

/** The operator API over real HTTP. What it may read is tested in packages/database/test/operator.test.ts. */
const KEY = process.env.HTTP_TEST_OPERATOR_KEY!;
const call = (path: string, init: { key?: string | null; method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
  fetch(`${BASE}/api/v1/operator${path}`, {
    method: init.method ?? "GET",
    headers: { ...(init.key === null ? {} : { "X-Operator-Key": init.key ?? KEY }), ...(init.body === undefined ? {} : { "Content-Type": "application/json" }), ...init.headers },
    body: init.body === undefined ? undefined : typeof init.body === "string" ? init.body : JSON.stringify(init.body),
    redirect: "manual",
  });
const PATHS = ["/overview", "/organizations", "/organizations/00000000-0000-0000-0000-000000000000", "/users", "/ai-usage", "/activity", "/contact-requests"];

type Registered = Awaited<ReturnType<typeof register>>;
let dana: Registered;

beforeAll(async () => {
  dana = await register("operator-dana");
});

describe("operator API access", () => {
  it("answers nobody without the key: not a visitor, not a signed-in owner, not another key", async () => {
    for (const path of PATHS) {
      expect((await call(path, { key: null })).status, path).toBe(401);
      expect((await call(path, { key: "another key" })).status, path).toBe(401);
      expect((await dana.client.get(`/api/v1/operator${path}`)).status, path).toBe(401);
    }
    for (const path of [`/users/${dana.userId}/blocked`, "/contact-requests/00000000-0000-0000-0000-000000000000"]) {
      expect((await call(path, { key: null, method: "PUT", body: { blocked: true } })).status, path).toBe(401);
      expect((await dana.client.request(`/api/v1/operator${path}`, { method: "PUT", json: { blocked: true } })).status, path).toBe(401);
    }
    expect((await dana.client.get("/api/v1/me")).status).toBe(200);
  });

  it("answers the key on every path, is never cached, and its key opens nothing else", async () => {
    for (const path of PATHS) {
      const response = await call(path);
      expect(response.status, path).toBe(path.includes("0000") ? 404 : 200);
      expect(response.headers.get("cache-control"), path).toBe("no-store");
      if (response.status === 404) expect((await response.json()).error.code).toBe("operator_not_found");
    }
    const me = await fetch(`${BASE}/api/v1/me`, { headers: { "X-Operator-Key": KEY } });
    expect(me.status).toBe(401);
  });

  it("refuses values outside the contract", async () => {
    for (const path of ["/overview?days=0", "/overview?days=91", "/users?take=101", "/users?status=x", "/activity?scope=auth", "/contact-requests?status=spam"]) {
      expect((await call(path)).status, path).toBe(422);
    }
    for (const body of [{}, { blocked: "yes" }, { blocked: true, extra: 1 }, "not json"]) {
      expect((await call(`/users/${dana.userId}/blocked`, { method: "PUT", body })).status).toBe(422);
    }
    expect((await call(`/users/${dana.userId}/blocked`, { method: "PUT", body: { blocked: true, pad: "x".repeat(2000) } })).status).toBe(413);
  });
});

describe("operator actions", () => {
  it("block a user at once, on every device, until the user is restored", async () => {
    const phone = new Client();
    await phone.post("/api/auth/sign-in/email", { email: dana.email, password: PASSWORD });
    expect((await phone.get("/api/v1/me")).status).toBe(200);

    const blocked = await call(`/users/${dana.userId}/blocked`, { method: "PUT", body: { blocked: true } });
    expect([blocked.status, await blocked.json()]).toEqual([200, { changed: true }]);
    expect((await phone.get("/api/v1/me")).status).toBe(401);
    expect((await dana.client.get("/api/v1/me")).status).toBe(401);
    expect((await new Client().post("/api/auth/sign-in/email", { email: dana.email, password: PASSWORD })).ok).toBe(false);

    const list = await (await call(`/users?search=${encodeURIComponent(dana.email)}`)).json();
    expect(list).toMatchObject({ total: 1, items: [{ id: dana.userId, email: dana.email, blocked: true, organizations: [{ id: dana.organizationId, role: "owner" }] }] });

    expect((await call(`/users/${dana.userId}/blocked`, { method: "PUT", body: { blocked: false } })).status).toBe(200);
    expect((await new Client().post("/api/auth/sign-in/email", { email: dana.email, password: PASSWORD })).ok).toBe(true);
    const actions = await ownerQuery("select action from audit_events where target_id = $1 and action like 'operator.%' order by created_at", [dana.userId]);
    expect(actions.map((row: { action: string }) => row.action)).toEqual(["operator.user_blocked", "operator.user_unblocked"]);
  });

  it("show a contact request and mark it handled", async () => {
    const email = `lead-${Date.now()}@example.test`;
    const sent = await new Client().post("/api/contact", { name: "Lead", email, company: "Acme", message: "Please call me back", locale: "en", website: "" });
    expect(sent.ok).toBe(true);
    const open = await (await call("/contact-requests?take=100")).json();
    const request = open.items.find((item: { email: string }) => item.email === email);
    expect(request).toMatchObject({ company: "Acme", message: "Please call me back", status: "new" });
    expect(await (await call(`/contact-requests/${request.id}`, { method: "PUT", body: { status: "handled" } })).json()).toEqual({ changed: true });
    const after = await (await call("/contact-requests?take=100")).json();
    expect(after.items.some((item: { id: string }) => item.id === request.id)).toBe(false);
  });
});
