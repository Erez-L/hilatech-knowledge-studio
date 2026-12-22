import { headers } from "next/headers";
import { redirect } from "@/i18n/navigation";
import { getAuth } from "@/server/auth";
import { backendConfigured } from "@/server/services";

/** Sends a visitor who already has a session from the sign-in and sign-up pages to the application. */
export async function redirectSignedIn(locale: string) {
  if (!backendConfigured()) return;
  if (await getAuth().api.getSession({ headers: await headers() })) redirect({ href: "/app", locale });
}
