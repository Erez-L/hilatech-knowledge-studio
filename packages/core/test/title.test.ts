import { describe, expect, it } from "vitest";
import { displayTitle } from "../src/title.ts";

describe("titles from file names", () => {
  it.each([
    ["refund-and_policy.pdf", "Refund and policy"],
    ["qa-test.txt", "QA test"],
    ["hr_onboarding-faq.docx", "HR onboarding FAQ"],
    ["saas-pricing.pdf", "SaaS pricing"],
    ["ZX-4471-manual.pdf", "ZX-4471 manual"],
    ["minutes-2026-12-22.txt", "Minutes 2026-12-22"],
    ["holiday-schedule-2027.txt", "Holiday schedule 2027"],
    ["read-it-first.txt", "Read it first"],
    ["נוהל-עבודה_מרחוק.docx", "נוהל עבודה מרחוק"],
    ["../../etc/passwd", "Passwd"],
    ["---.txt", "---.txt"],
  ])("%s → %s", (name, title) => expect(displayTitle(name).title).toBe(title));

  it("drops control and direction characters from the stored name", () => {
    expect(displayTitle("a\u202Egpj.\u0007pdf").filename).toBe("agpj.pdf");
  });
});
