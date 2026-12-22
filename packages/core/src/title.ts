/** Written in capitals in a title. Only abbreviations that are not also ordinary words ("it", "us" are left out). */
const ABBREVIATIONS = new Set([
  "ai", "api", "b2b", "b2c", "ceo", "cfo", "cto", "crm", "erp", "faq", "gdpr", "hr", "iso", "kpi", "nda", "okr",
  "pdf", "pos", "qa", "rfp", "roi", "saas", "seo", "sla", "sop", "sso", "ui", "ux", "vat", "vpn",
]);

/** A readable title and a safe name from an uploaded file's name: "refund-and_policy.pdf" → "Refund and policy". */
export function displayTitle(filename: string): { title: string; filename: string } {
  // Keep only the last path segment, drop control and direction characters, bound the length.
  const base = filename.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, "").trim().slice(0, 255) || "document";
  const stem =
    clean
      .replace(/\.[A-Za-z0-9]{1,8}$/, "")
      .replace(/_+/g, " ")
      // Hyphens separate words, except inside a code ("ZX-4471") and between numbers ("2026-12-22").
      .replace(/-+/g, (run, at: number, whole: string) => {
        const after = /^\d/.test(whole.slice(at + run.length));
        const before = /(?:^|[^A-Za-z0-9])[A-Z]{1,5}$|\d$/.test(whole.slice(0, at));
        return run === "-" && after && before ? "-" : " ";
      })
      .replace(/\s+/g, " ")
      .trim() || clean;
  const words = stem
    .split(" ")
    .map((word) => (ABBREVIATIONS.has(word.toLowerCase()) ? (word.toLowerCase() === "saas" ? "SaaS" : word.toUpperCase()) : word))
    .join(" ");
  return { title: (words.charAt(0).toLocaleUpperCase() + words.slice(1)).slice(0, 255), filename: clean };
}
