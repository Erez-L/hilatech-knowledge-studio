import { previewAccountDeletion } from "@hilatech-ks/database";
import { deleteAccountSchema, deleteOwnAccount, requireUser } from "@/server/account";
import { getAuth } from "@/server/auth";
import { json, route } from "@/server/http";
import { getServices } from "@/server/services";
import { readBody } from "../auth/_shared";

export const runtime = "nodejs";

/** The account and what deleting it would do. */
export const GET = route(async ({ request, requestId }) => {
  const user = await requireUser(request);
  const effects = await previewAccountDeletion(getServices().db, user.id);
  return json(
    {
      email: user.email,
      organizations: effects.map((e) => ({ id: e.organizationId, name: e.organizationName, outcome: e.outcome, documentCount: e.documentCount })),
    },
    requestId,
  );
});

export const DELETE = route(async ({ request, requestId }) => {
  const user = await requireUser(request);
  await deleteOwnAccount(user.id, await readBody(request, deleteAccountSchema), requestId);
  const response = json({ deleted: true }, requestId);
  // The session row is gone with the account; this clears the browser's cookie as well.
  const signedOut = await getAuth().api.signOut({ headers: request.headers, returnHeaders: true }).catch(() => null);
  for (const cookie of signedOut?.headers.getSetCookie() ?? []) response.headers.append("set-cookie", cookie);
  return response;
});
