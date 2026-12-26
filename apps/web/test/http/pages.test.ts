import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BASE } from "./client.ts";

/** Server-rendered pages, against the production build (see scripts/http-tests.sh). */

const here = path.dirname(fileURLToPath(import.meta.url));
const messages = async (locale: "he" | "en") =>
  JSON.parse(await readFile(path.join(here, "..", "..", "messages", `${locale}.json`), "utf8")) as {
    notFound: { title: string };
    auth: { showPassword: string };
  };
// The HTML escapes apostrophes and quotes; compare on text that has none.
const plain = (text: string) => text.replace(/['’"].*$/, "");

describe("not-found page", () => {
  for (const [locale, dir] of [["he", "rtl"], ["en", "ltr"]] as const) {
    it(`is rendered on the server in ${locale}, with lang and dir, and a 404 status`, async () => {
      const response = await fetch(`${BASE}/${locale}/no-such-page-${Date.now()}`, { redirect: "manual" });
      expect(response.status).toBe(404);
      const html = await response.text();
      expect(html).toMatch(new RegExp(`<html[^>]*\\slang="${locale}"`));
      expect(html).toMatch(new RegExp(`<html[^>]*\\sdir="${dir}"`));
      // In the server-rendered heading, not only in the script payload that hydrates the page.
      const title = plain((await messages(locale)).notFound.title);
      expect(html).toMatch(new RegExp(`<h1[^>]*>${title}`));
    });
  }
});

describe("password fields", () => {
  for (const locale of ["he", "en"] as const) {
    for (const page of ["sign-in", "sign-up", "reset-password?token=example"]) {
      it(`${page} (${locale}) hides the password and has one button to show it, on the left`, async () => {
        const html = await (await fetch(`${BASE}/${locale}/${page}`)).text();
        const { showPassword } = (await messages(locale)).auth;
        const inputs = html.match(/<input[^>]*name="password"[^>]*>/g) ?? [];
        expect(inputs).toHaveLength(1);
        expect(inputs[0]).toContain('type="password"');
        expect(inputs[0]).toMatch(/class="[^"]*\bltr-run\b/);
        const buttons = (html.match(/<button[^>]*>/g) ?? []).filter((tag) => tag.includes(`aria-label="${showPassword}"`));
        expect(buttons).toHaveLength(1);
        // It must not send the form, and it sits on the left in both directions.
        expect(buttons[0]).toContain('type="button"');
        expect(buttons[0]).toMatch(/class="[^"]*\bleft-0\.5\b/);
        expect(buttons[0]).toContain(`aria-controls="${inputs[0]!.match(/id="([^"]+)"/)![1]}"`);
      });
    }
  }
});
