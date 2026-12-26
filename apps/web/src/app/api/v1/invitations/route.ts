import { requireCapability, requireContext } from "@/server/context";
import { json, route } from "@/server/http";
import { invite, inviteSchema, listInvitations } from "@/server/invitations";
import { readBody } from "../auth/_shared";

export const runtime = "nodejs";

/** Invitations of the caller's organization that are still waiting for an answer. */
export const GET = route(async ({ request, requestId }) => {
  const ctx = await requireContext(request, { beforeTerms: true });
  requireCapability(ctx, "members.manage");
  return json({ invitations: await listInvitations(ctx) }, requestId);
});

/** Invites an address to the caller's organization and sends the link by email. */
export const POST = route(async ({ request, requestId }) => {
  const ctx = await requireContext(request);
  requireCapability(ctx, "members.manage");
  const invitation = await invite(ctx, await readBody(request, inviteSchema), requestId);
  return json({ invitation }, requestId, 201);
});
