import { clientIp } from "@/lib/client-ip";
import { json, route } from "@/server/http";
import { accept, acceptSchema } from "@/server/invitations";
import { readBody } from "../../auth/_shared";

export const runtime = "nodejs";

/**
 * Accepts an invitation. Sent when the person presses the button on the invitation page:
 * mail scanners that open links cannot use up the token.
 */
export const POST = route(async ({ request, requestId }) => {
  const input = await readBody(request, acceptSchema);
  return json({ accepted: await accept(input, request, clientIp(request.headers), requestId) }, requestId, 201);
});
