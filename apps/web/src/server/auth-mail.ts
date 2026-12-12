import "server-only";
import type { Mailer } from "@hilatech-ks/core";
import { AppError, log } from "@hilatech-ks/shared";

const subjects = {
  verify_email: { en: "Confirm your email address", he: "אישור כתובת האימייל שלך" },
  reset_password: { en: "Reset your password", he: "איפוס הסיסמה שלך" },
} as const;
const bodies = {
  verify_email: {
    en: (url: string) => `Open this link to confirm your email address for HilaTech Knowledge Studio:\n\n${url}\n\nThe link expires in one hour. If you did not create an account, ignore this message.`,
    he: (url: string) => `פתחו את הקישור הבא כדי לאשר את כתובת האימייל שלכם ב-HilaTech Knowledge Studio:\n\n${url}\n\nהקישור תקף לשעה. אם לא יצרתם חשבון, אפשר להתעלם מההודעה.`,
  },
  reset_password: {
    en: (url: string) => `Open this link to choose a new password for HilaTech Knowledge Studio:\n\n${url}\n\nThe link expires in one hour. If you did not ask for this, ignore this message; your password stays the same.`,
    he: (url: string) => `פתחו את הקישור הבא כדי לבחור סיסמה חדשה ב-HilaTech Knowledge Studio:\n\n${url}\n\nהקישור תקף לשעה. אם לא ביקשתם זאת, אפשר להתעלם מההודעה; הסיסמה לא תשתנה.`,
  },
} as const;

export type AuthMailKind = keyof typeof subjects;

/** Sends one of the account emails in the recipient's language. Throws `not_configured` without a mail transport. */
export async function sendAuthMail(mailer: Mailer | null, kind: AuthMailKind, to: { email: string; locale: "en" | "he" }, url: string) {
  if (!mailer) {
    // No mail transport: fail loudly rather than accept a sign-up that can never be confirmed.
    log("error", "mail.not_configured", { kind });
    throw new AppError("not_configured", "Email delivery is not configured");
  }
  await mailer.send({ to: to.email, kind, subject: subjects[kind][to.locale], text: bodies[kind][to.locale](url) });
}

const roleNames = { admin: { en: "an administrator", he: "מנהל/ת" }, member: { en: "a member", he: "חבר/ת צוות" } } as const;

/** Tells a person they were invited to an organization, in the language the inviter was using. */
export async function sendInvitationMail(
  mailer: Mailer,
  to: { email: string; locale: "en" | "he" },
  invitation: { organizationName: string; inviterName: string; role: "admin" | "member"; url: string; validDays: number },
) {
  const { organizationName, inviterName, role, url, validDays } = invitation;
  const subject = to.locale === "he" ? `הזמנה להצטרף אל ${organizationName} ב-HilaTech Knowledge Studio` : `Invitation to join ${organizationName} on HilaTech Knowledge Studio`;
  const text =
    to.locale === "he"
      ? `${inviterName} הזמין/ה אותך להצטרף אל "${organizationName}" ב-HilaTech Knowledge Studio בתור ${roleNames[role].he}.\n\nלהצטרפות, פתחו את הקישור הבא:\n\n${url}\n\nהקישור תקף ל-${validDays} ימים ופועל פעם אחת. אם לא ציפיתם להזמנה הזאת, אפשר להתעלם מההודעה.`
      : `${inviterName} invited you to join "${organizationName}" on HilaTech Knowledge Studio as ${roleNames[role].en}.\n\nTo join, open this link:\n\n${url}\n\nThe link is valid for ${validDays} days and works once. If you were not expecting this invitation, ignore this message.`;
  await mailer.send({ to: to.email, kind: "invitation", subject, text });
}
