import "server-only";
import { z } from "zod";
import { deleteAccount } from "@hilatech-ks/core";
import { AppError } from "@hilatech-ks/shared";
import { getAuth } from "./auth";
import { auditDenied, enforceRateLimit } from "./http";
import { getServices } from "./services";

export const deleteAccountSchema = z.object({
  password: z.string().min(1).max(128),
  /** The organizations the person was told would be deleted with the account. */
  organizationIds: z.array(z.uuid()).max(200),
});

/**
 * The signed-in person, by session alone. requireContext also asks for an organization, and a
 * person who was removed from their only one must still be able to delete their account.
 */
export async function requireUser(request: Request): Promise<{ id: string; email: string }> {
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) throw new AppError("unauthenticated", "Sign in to continue");
  return { id: session.user.id, email: session.user.email };
}

/** Deletes the account after checking the password again: an open session alone is not enough. */
export async function deleteOwnAccount(userId: string, input: z.infer<typeof deleteAccountSchema>, requestId: string): Promise<void> {
  await enforceRateLimit("account-delete", userId, 5, 900);
  const context = await getAuth().$context;
  const accounts = await context.internalAdapter.findAccounts(userId);
  const hash = accounts.find((account) => account.providerId === "credential")?.password;
  if (!hash || !(await context.password.verify({ hash, password: input.password }))) {
    await auditDenied("account.deleted", { organizationId: null, userId }, requestId, { reason: "password" });
    throw new AppError("forbidden", "The password is incorrect");
  }
  const { status } = await deleteAccount(getServices(), { userId, confirmedOrganizationIds: input.organizationIds, correlationId: requestId });
  if (status === "not_found") throw new AppError("not_found");
  if (status === "last_owner") throw new AppError("conflict", "Hand over the ownership of your organization first");
  if (status === "not_confirmed") throw new AppError("conflict", "Your organizations have changed. Check what will be deleted and confirm again");
}
