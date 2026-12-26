import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isAppError, parseConfig } from "@hilatech-ks/shared";
import { assertOperatorKey } from "../../src/server/operator-key";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const codeOf = (work: () => void) => {
  try {
    work();
    return "accepted";
  } catch (error) {
    return isAppError(error) ? error.code : "unexpected";
  }
};

describe("operator key", () => {
  it("opens nothing while no hash is configured, whatever is presented", () => {
    for (const key of [null, "", "anything"]) expect(codeOf(() => assertOperatorKey(key, []))).toBe("not_found");
  });

  it("accepts the key, and both keys while one replaces the other", () => {
    expect(codeOf(() => assertOperatorKey("new", [sha("old"), sha("new")]))).toBe("accepted");
    expect(codeOf(() => assertOperatorKey("old", [sha("old"), sha("new")]))).toBe("accepted");
  });

  it("refuses a missing key, another key, and the hash itself", () => {
    // The hash of an empty string must not turn a missing key into a valid one.
    for (const key of [null, "", "other", sha("key")]) expect(codeOf(() => assertOperatorKey(key, [sha("key"), sha("")]))).toBe("unauthenticated");
  });
});

describe("operator configuration", () => {
  const app = "postgres://app@localhost/db";
  const operator = "postgres://operator@localhost/db";

  it("is off by default, and when the variables are present but empty", () => {
    expect(parseConfig({}).OPERATOR_KEY_SHA256).toEqual([]);
    const empty = parseConfig({ OPERATOR_KEY_SHA256: "", OPERATOR_DATABASE_URL: "" });
    expect(empty.OPERATOR_KEY_SHA256).toEqual([]);
    expect(empty.OPERATOR_DATABASE_URL).toBeUndefined();
  });

  it("refuses a value that is not a hash, a missing database role, and the application's own role", () => {
    const hash = sha("key");
    expect(parseConfig({ DATABASE_URL: app, OPERATOR_KEY_SHA256: `${hash}, ${sha("next")}`, OPERATOR_DATABASE_URL: operator }).OPERATOR_KEY_SHA256).toHaveLength(2);
    expect(() => parseConfig({ OPERATOR_KEY_SHA256: "the-key-itself", OPERATOR_DATABASE_URL: operator })).toThrow(/OPERATOR_KEY_SHA256/);
    expect(() => parseConfig({ OPERATOR_KEY_SHA256: hash })).toThrow(/OPERATOR_DATABASE_URL is required/);
    expect(() => parseConfig({ DATABASE_URL: app, OPERATOR_KEY_SHA256: hash, OPERATOR_DATABASE_URL: app })).toThrow(/role of its own/);
  });
});
