import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import {
  acceptInvitation,
  createInvitation,
  createOrganizationWithOwner,
  findOpenInvitationByTokenHash,
  findUserByEmail,
  getMembership,
  listOpenInvitations,
  recordAudit,
  recordLegalAcceptance,
  revokeInvitation,
  withTenant,
  type InvitationRow,
} from "@hilatech-ks/database";
import { AppError, log } from "@hilatech-ks/shared";
import { getAuth, withoutOwnOrganization } from "./auth";
import { sendInvitationMail } from "./auth-mail";
import type { RequestContext } from "./context";
import { enforceRateLimit } from "./http";
import { acceptedLegal } from "./legal";
import { getServices } from "./services";

/**
 * Invitations: the only way to add a person to an organization.
 *
 * 1. `invite`: a member who may manage members names an address and a role. A link with a
 *    one-time token goes to that address. It works for INVITATION_VALID_DAYS days.
 * 2. `lookupInvitation`: the page behind the link shows who invited the person and to what.
 * 3. `acceptInvitation`: a person who already has an account must be signed in to it; a person
 *    without one chooses a name and a password, and the account is created for the invited
 *    address only. Receiving the link proves the address, so this works while public sign-up
 *    is closed, and the new account gets no organization of its own.
 */

export const INVITATION_VALID_DAYS = 7;

export const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(["admin", "member"]),
  locale: z.enum(["en", "he"]),
});
export const tokenSchema = z.object({ token: z.string().min(20).max(200) });
export const acceptSchema = tokenSchema.extend({
  name: z.string().trim().min(1).max(120).optional(),
  password: z.string().min(10).max(128).optional(),
  /** See registration.ts. Needed for a new account only; an existing one is asked inside the application. */
  legalVersion: z.string().max(40).optional(),
  locale: z.enum(["en", "he"]).optional(),
});

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const who = (ip: string | null) => ip ?? "unidentified";

export function invitationView(row: InvitationRow) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    expired: row.expiresAt <= new Date(),
  };
}
export type InvitationView = ReturnType<typeof invitationView>;

const audit = (ctx: RequestContext, action: string, invitation: InvitationRow, requestId: string) =>
  withTenant(getServices().db, ctx.tenant.organizationId, (tx) =>
    recordAudit(tx, {
      organizationId: ctx.tenant.organizationId, actorUserId: ctx.user.id, actorKind: "user", action,
      targetType: "invitation", targetId: invitation.id, outcome: "success", metadata: { role: invitation.role }, correlationId: requestId,
    }),
  );

export async function listInvitations(ctx: RequestContext): Promise<InvitationView[]> {
  return (await listOpenInvitations(getServices().db, ctx.tenant.organizationId)).map(invitationView);
}

/** Sends an invitation. Inviting an address again replaces the earlier link. */
export async function invite(ctx: RequestContext, input: z.infer<typeof inviteSchema>, requestId: string): Promise<InvitationView> {
  const { config, db, mailer } = getServices();
  if (!mailer) throw new AppError("not_configured", "Email delivery is not configured");
  if (ctx.organization.kind === "demo") throw new AppError("forbidden", "The demo organization takes no members");
  await enforceRateLimit("invite-org", ctx.tenant.organizationId, 30, 3600);
  await enforceRateLimit("invite-address", sha256(`${ctx.tenant.organizationId}:${input.email}`).slice(0, 32), 3, 3600);

  // The caller can already see the member list, so saying "already a member" reveals nothing new.
  // Whether the address has an account elsewhere is never revealed: the invitation is sent either way.
  const existing = await findUserByEmail(db, input.email);
  if (existing && (await getMembership(db, existing.id, ctx.tenant.organizationId))) {
    throw new AppError("conflict", "This person is already a member");
  }

  const token = randomBytes(32).toString("base64url");
  const invitation = await createInvitation(db, {
    organizationId: ctx.tenant.organizationId,
    email: input.email,
    role: input.role,
    locale: input.locale,
    tokenHash: sha256(token),
    invitedByUserId: ctx.user.id,
    expiresAt: new Date(Date.now() + INVITATION_VALID_DAYS * 24 * 3600 * 1000),
  });
  try {
    await sendInvitationMail(mailer, { email: input.email, locale: input.locale }, {
      organizationName: ctx.organization.name,
      inviterName: ctx.user.name?.trim() || ctx.user.email,
      role: input.role,
      url: `${config.APP_BASE_URL}/${input.locale}/invite?token=${encodeURIComponent(token)}`,
      validDays: INVITATION_VALID_DAYS,
    });
  } catch (error) {
    // No link reached the person: do not leave an invitation that nobody can accept.
    await revokeInvitation(db, ctx.tenant.organizationId, invitation.id);
    throw error;
  }
  await audit(ctx, "invitation.created", invitation, requestId);
  return invitationView(invitation);
}

export async function revoke(ctx: RequestContext, invitationId: string, requestId: string): Promise<void> {
  const revoked = await revokeInvitation(getServices().db, ctx.tenant.organizationId, invitationId);
  if (!revoked) throw new AppError("not_found");
  await audit(ctx, "invitation.revoked", revoked, requestId);
}

async function openInvitation(token: string) {
  const found = await findOpenInvitationByTokenHash(getServices().db, sha256(token));
  // One answer for unknown, used, revoked and expired links.
  if (!found) throw new AppError("not_found", "This invitation is invalid or has expired");
  return found;
}

const sessionUser = async (request: Request) => (await getAuth().api.getSession({ headers: request.headers }))?.user ?? null;

/**
 * What the invitation page shows. Only the holder of the link sees this, and the link was sent
 * to the invited address, so telling them whether that address has an account is not a leak.
 */
export async function lookupInvitation(token: string, request: Request, ip: string | null) {
  await enforceRateLimit("invite-lookup-ip", who(ip), 30, 60);
  const { invitation, organizationName } = await openInvitation(token);
  const account = await findUserByEmail(getServices().db, invitation.email);
  const user = await sessionUser(request);
  return {
    organizationName,
    email: invitation.email,
    role: invitation.role,
    hasAccount: Boolean(account),
    /** "match": signed in as the invited address. "other": signed in as someone else. */
    session: !user ? ("none" as const) : account && user.id === account.id ? ("match" as const) : ("other" as const),
  };
}

/** Accepts an invitation and returns the organization the person joined. */
export async function accept(input: z.infer<typeof acceptSchema>, request: Request, ip: string | null, requestId: string) {
  const { db } = getServices();
  await enforceRateLimit("invite-accept-ip", who(ip), 10, 60);
  const { invitation } = await openInvitation(input.token);

  let userId: string;
  let created: { name: string } | null = null;
  const account = await findUserByEmail(db, invitation.email);
  if (account) {
    // The link alone is not enough for an existing account: its owner must be signed in.
    const user = await sessionUser(request);
    if (!user) throw new AppError("unauthenticated", "Sign in to accept this invitation");
    if (user.id !== account.id) throw new AppError("forbidden", "Sign in with the invited address to accept this invitation");
    userId = account.id;
  } else {
    const { name, password } = input;
    if (!name || !password) throw new AppError("validation", "Enter your name and a password of at least 10 characters");
    const legal = acceptedLegal(input.legalVersion);
    const context = await getAuth().$context;
    const passwordHash = await context.password.hash(password);
    const user = await withoutOwnOrganization(() =>
      context.internalAdapter.createUser(
        // The link reached the invited address, so the address is confirmed.
        { email: invitation.email, name, emailVerified: true, locale: invitation.locale },
        { method: "email-password" },
      ),
    );
    if (!user) throw new AppError("internal", "The account could not be created");
    await context.internalAdapter.linkAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: passwordHash });
    if (legal) await recordLegalAcceptance(db, { userId: user.id, ...legal, locale: input.locale ?? invitation.locale, source: "invitation" });
    userId = user.id;
    created = { name };
  }

  const accepted = await acceptInvitation(db, invitation.id, userId);
  if (!accepted) {
    if (created) {
      // Revoked in the same moment: the new account must still belong somewhere.
      await createOrganizationWithOwner(db, { name: created.name.slice(0, 100), slug: `org-${userId.replace(/-/g, "").slice(0, 20)}`, ownerUserId: userId });
    }
    throw new AppError("not_found", "This invitation is invalid or has expired");
  }
  await withTenant(db, accepted.organizationId, (tx) =>
    recordAudit(tx, {
      organizationId: accepted.organizationId, actorUserId: userId, actorKind: "user", action: "invitation.accepted",
      targetType: "invitation", targetId: accepted.id, outcome: "success", metadata: { role: accepted.role, newAccount: Boolean(created) }, correlationId: requestId,
    }),
  );
  log("info", "invitation.accepted", { newAccount: Boolean(created) });
  return { organizationId: accepted.organizationId, email: accepted.email, newAccount: Boolean(created) };
}
