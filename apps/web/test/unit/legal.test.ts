import { describe, expect, it } from "vitest";
import { parseConfig } from "@hilatech-ks/shared";
import { hasOpenNote, parseLegalText } from "../../src/lib/legal";

describe("text of the terms and the privacy policy", () => {
  it("is split into headings, paragraphs, lists and tables; the first-level title is left to the page", () => {
    const source = ["# Title", "", "First **bold** line.", "Second line.", "", "- a", "- b", "", "- c", "", "## 1. Heading", "", "| A | B |", "| --- | --- |", "| 1 | 2 |", "", "| C |", "| --- |"].join("\n");
    expect(parseLegalText(source)).toEqual([
      { kind: "paragraph", text: "First **bold** line." },
      { kind: "paragraph", text: "Second line." },
      { kind: "list", items: ["a", "b"] },
      { kind: "list", items: ["c"] },
      { kind: "heading", text: "1. Heading" },
      { kind: "table", head: ["A", "B"], rows: [["1", "2"]] },
      { kind: "table", head: ["C"], rows: [] },
    ]);
  });

  it("is refused while a note in square brackets is still open", () => {
    expect(hasOpenNote("נמחק אחרי 30 יום **[החלטה 2]**")).toBe(true);
    expect(hasOpenNote("בתוקף מיום [תאריך]")).toBe(true);
    expect(hasOpenNote("See [the site](https://example.com) (section 3).")).toBe(false);
  });
});

describe("switches", () => {
  it("are off by default, and the texts cannot be switched on without a place and a version", () => {
    expect(parseConfig({})).toMatchObject({ LEGAL_PAGES: false, RETENTION_ENABLED: false });
    expect(() => parseConfig({ LEGAL_PAGES: "true" })).toThrow(/LEGAL_DIR and LEGAL_VERSION/);
    expect(() => parseConfig({ LEGAL_PAGES: "true", LEGAL_DIR: "/srv/legal", LEGAL_VERSION: "" })).toThrow(/LEGAL_VERSION/);
    expect(parseConfig({ LEGAL_PAGES: "true", LEGAL_DIR: "/srv/legal", LEGAL_VERSION: "2027-01-10", RETENTION_ENABLED: "true" }).LEGAL_PAGES).toBe(true);
    expect(() => parseConfig({ LEGAL_PAGES: "true", LEGAL_DIR: "/srv/legal", LEGAL_VERSION: "2027-01-10" })).toThrow(/RETENTION_ENABLED/);
  });

  it("show a draft only together with the pages, and still not without the deletion that the text promises", () => {
    const pages = { LEGAL_PAGES: "true", LEGAL_DIR: "/srv/legal", LEGAL_VERSION: "2026-12-29-draft", LEGAL_DRAFT: "true" };
    expect(parseConfig({ ...pages, RETENTION_ENABLED: "true" }).LEGAL_DRAFT).toBe(true);
    expect(() => parseConfig(pages)).toThrow(/RETENTION_ENABLED/);
    expect(() => parseConfig({ LEGAL_DRAFT: "true" })).toThrow(/LEGAL_PAGES/);
  });
});
