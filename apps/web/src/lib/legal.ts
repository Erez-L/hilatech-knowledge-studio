/** The small part of Markdown that the terms and the privacy policy use. */
export type LegalBlock =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] };

const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());

/** Splits a text into blocks. Consecutive list or table lines are one block. The first-level title is the page's own. */
export function parseLegalText(source: string): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  let open: "list" | "table" | null = null;
  for (const line of source.split("\n")) {
    const text = line.trim();
    const last = blocks.at(-1);
    if (!text) open = null;
    else if (text.startsWith("# ")) open = null;
    else if (text.startsWith("## ")) {
      blocks.push({ kind: "heading", text: text.slice(3) });
      open = null;
    } else if (text.startsWith("- ")) {
      if (open === "list" && last?.kind === "list") last.items.push(text.slice(2));
      else blocks.push({ kind: "list", items: [text.slice(2)] });
      open = "list";
    } else if (text.startsWith("|")) {
      if (open === "table" && last?.kind === "table") {
        if (!/^[|\s:-]+$/.test(text)) last.rows.push(cells(text));
      } else blocks.push({ kind: "table", head: cells(text), rows: [] });
      open = "table";
    } else {
      blocks.push({ kind: "paragraph", text });
      open = null;
    }
  }
  return blocks;
}

/** Screens that work before the terms are accepted: deleting the account, and the team that may have to be handed over first. */
export const OPEN_BEFORE_TERMS = ["/app/account", "/app/team"];

/** A note in square brackets marks a place that somebody still has to decide or fill in. */
export const hasOpenNote = (source: string) => /\[[^\]\n]+\](?!\()/.test(source);
