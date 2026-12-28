import "server-only";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { hasAcceptedLegal } from "@hilatech-ks/database";
import { AppError, getConfig, log } from "@hilatech-ks/shared";
import { hasOpenNote } from "@/lib/legal";
import { getServices } from "./services";

export type LegalKind = "terms" | "privacy";
export type Legal = { version: string; hash: string; texts: Record<LegalKind, string>; draft: boolean };

// One read per server process: a changed text comes with a new version and a restart.
let cached: Legal | undefined;

/**
 * The terms and the privacy policy as they are shown, a draft included, or null while they are switched off.
 *
 * The texts are not part of this repository. They are two files on the server, `terms.md` and `privacy.md` in
 * LEGAL_DIR, put there once their wording is approved. With LEGAL_PAGES on and a text missing, empty or still
 * holding a note in square brackets, this throws: sign-up stops and the health check fails, instead of people
 * accepting something that is not there.
 */
export function getLegalPages(): Legal | null {
  const { LEGAL_PAGES, LEGAL_DIR, LEGAL_VERSION, LEGAL_DRAFT } = getConfig();
  if (!LEGAL_PAGES) return null;
  if (cached) return cached;
  const read = (kind: LegalKind) => {
    let text = "";
    try {
      text = readFileSync(path.join(/* turbopackIgnore: true */ LEGAL_DIR!, `${kind}.md`), "utf8").trim();
    } catch {
      /* reported below */
    }
    const problem = !text ? "missing" : hasOpenNote(text) ? "open_note" : null;
    if (problem) {
      log("error", "legal.text_unusable", { document: kind, problem });
      throw new AppError("not_configured", "The terms are not available");
    }
    return text;
  };
  const texts = { terms: read("terms"), privacy: read("privacy") };
  const hash = createHash("sha256").update(JSON.stringify([texts.terms, texts.privacy])).digest("hex");
  cached = { version: LEGAL_VERSION!, hash, texts, draft: LEGAL_DRAFT };
  return cached;
}

/** The texts that people are asked to accept: null while they are off, and while they are only a draft. */
export function getLegal(): Legal | null {
  const legal = getLegalPages();
  return legal?.draft ? null : legal;
}

/** True when the texts are on and this person has not accepted the current version yet. */
export async function mustAcceptLegal(userId: string): Promise<boolean> {
  const legal = getLegal();
  return legal !== null && !(await hasAcceptedLegal(getServices().db, userId, legal.version));
}

/** For a new account: the version the form was ticked for has to be the current one. Null while the texts are off. */
export function acceptedLegal(version: string | undefined): { version: string; documentHash: string } | null {
  const legal = getLegal();
  if (!legal) return null;
  if (version !== legal.version) throw new AppError("legal_acceptance_required", "Accept the current terms and privacy policy");
  return { version: legal.version, documentHash: legal.hash };
}
