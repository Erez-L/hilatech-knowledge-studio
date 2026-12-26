import { listMembers } from "@hilatech-ks/database";
import { requireCapability, requireContext } from "@/server/context";
import { json, route } from "@/server/http";
import { getServices } from "@/server/services";

export const runtime = "nodejs";

// People are added through invitations only (see /api/v1/invitations): nobody becomes a member
// of an organization without accepting.
export const GET = route(async ({ request, requestId }) => {
  const ctx = await requireContext(request, { beforeTerms: true });
  requireCapability(ctx, "members.view");
  const members = await listMembers(getServices().db, ctx.tenant.organizationId);
  return json({ members: members.map((m) => ({ ...m, joinedAt: m.joinedAt.toISOString() })) }, requestId);
});
