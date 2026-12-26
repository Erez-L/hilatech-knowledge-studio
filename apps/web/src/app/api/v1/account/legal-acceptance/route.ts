import { z } from "zod";
import { recordLegalAcceptance } from "@hilatech-ks/database";
import { requireUser } from "@/server/account";
import { json, route } from "@/server/http";
import { acceptedLegal } from "@/server/legal";
import { getServices } from "@/server/services";
import { readBody } from "../../auth/_shared";

export const runtime = "nodejs";

const schema = z.object({ legalVersion: z.string().max(40), locale: z.enum(["en", "he"]) });

/** The signed-in person accepts the current version: an account from before the terms, or a new version. */
export const POST = route(async ({ request, requestId }) => {
  const user = await requireUser(request);
  const input = await readBody(request, schema);
  const legal = acceptedLegal(input.legalVersion);
  if (legal) await recordLegalAcceptance(getServices().db, { userId: user.id, ...legal, locale: input.locale, source: "sign_in" });
  return json({ accepted: legal !== null }, requestId);
});
