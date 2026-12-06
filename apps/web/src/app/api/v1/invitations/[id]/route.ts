import { requireCapability, requireContext } from "@/server/context";
import { json, route, uuidParam } from "@/server/http";
import { revoke } from "@/server/invitations";

export const runtime = "nodejs";

/** Revokes an invitation that was not accepted yet: its link stops working. */
export const DELETE = route<{ id: string }>(async ({ request, params, requestId }) => {
  const ctx = await requireContext(request);
  requireCapability(ctx, "members.manage");
  await revoke(ctx, uuidParam(params.id), requestId);
  return json({ revoked: true }, requestId);
});
