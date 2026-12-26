import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LegalPage } from "@/components/legal/legal-page";

// Read for every request: one build serves a server with the texts and one without them.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: (await getTranslations({ locale, namespace: "legal" }))("privacy") };
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  return <LegalPage kind="privacy" locale={(await params).locale} />;
}
