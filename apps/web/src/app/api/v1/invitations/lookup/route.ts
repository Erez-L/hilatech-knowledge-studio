import { clientIp } from "@/lib/client-ip";
import { json, route } from "@/server/http";
import { lookupInvitation, tokenSchema } from "@/server/invitations";
import { readBody } from "../../auth/_shared";

export const runtime = "nodejs";

/** Describes the invitation behind a link. A POST, so the token stays out of URLs and access logs. */
export const POST = route(async ({ request, requestId }) => {
  const { token } = await readBody(request, tokenSchema);
  return json({ invitation: await lookupInvitation(token, request, clientIp(request.headers)) }, requestId);
});
