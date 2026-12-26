import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AcceptInvitation } from "@/components/auth/auth-forms";
import { getLegal } from "@/server/legal";
import { backendConfigured } from "@/server/services";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  // The token is in the address: keep it out of search engines and out of Referer headers.
  return { title: (await getTranslations({ locale, namespace: "auth.invite" }))("title"), robots: { index: false }, referrer: "no-referrer" };
}

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <AcceptInvitation token={typeof token === "string" ? token : null} legalVersion={backendConfigured() ? (getLegal()?.version ?? null) : null} />;
}
