import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

/** infrastructure/deploy/operator-role.sh with a stand-in for `docker` on the PATH, like backup-script.test.ts. */
const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../infrastructure/deploy/operator-role.sh");
const bashWorks = (() => {
  try {
    return execFileSync("bash", ["-c", "echo ok"], { encoding: "utf8" }).trim() === "ok";
  } catch {
    return false;
  }
})();
const HASH = "a".repeat(64);

describe.skipIf(!bashWorks)("operator-role.sh", () => {
  const roots: string[] = [];
  afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

  const setup = (dockerExit = 0) => {
    const root = mkdtempSync(path.join(os.tmpdir(), "hks-operator-"));
    roots.push(root);
    const bin = path.join(root, "bin");
    const home = path.join(root, "opt");
    mkdirSync(bin);
    mkdirSync(home);
    writeFileSync(path.join(home, "operator-role.sh"), readFileSync(script, "utf8").replace(/\r\n/g, "\n"));
    writeFileSync(path.join(bin, "docker"), `#!/usr/bin/env bash\necho "$*" > "$STUB_DIR/args"\ncat > "$STUB_DIR/sql"\nexit ${dockerExit}\n`);
    chmodSync(path.join(bin, "docker"), 0o755);
    const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : null);
    return {
      env: path.join(home, "operator.env"),
      run: (...args: string[]) =>
        spawnSync("bash", [path.join(home, "operator-role.sh"), ...args], {
          encoding: "utf8",
          env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`, STUB_DIR: root },
        }),
      args: () => read(path.join(root, "args")),
      sql: () => read(path.join(root, "sql")),
      settings: () => read(path.join(home, "operator.env")),
    };
  };

  it("gives the role a new password, stores it for ks-web only, and shows it nowhere", () => {
    const { run, args, sql, settings, env } = setup();
    const result = run(HASH);
    expect(result.status, result.stderr).toBe(0);
    const password = /postgres:\/\/hks_operator:([0-9a-f]{64})@ks-postgres:5432\/hks/.exec(settings()!)![1]!;
    expect(settings()).toContain(`OPERATOR_KEY_SHA256=${HASH}\n`);
    expect(sql()).toContain(`PASSWORD '${password}'`);
    expect(sql()).toMatch(/NOSUPERUSER NOBYPASSRLS/);
    expect(args()).not.toContain(password);
    expect(result.stdout + result.stderr).not.toContain(password);
    if (process.platform !== "win32") expect(statSync(env).mode & 0o777).toBe(0o600);
  });

  it("changes nothing when it is given a key instead of a hash, or when the database refuses", () => {
    const wrong = setup();
    for (const args of [[], ["my-key"], [HASH.toUpperCase()], [`${HASH}\n${HASH}`]]) expect(wrong.run(...args).status).not.toBe(0);
    expect(wrong.args()).toBeNull();
    const down = setup(1);
    expect(down.run(HASH).status).not.toBe(0);
    expect(down.settings()).toBeNull();
  });
});
