import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Team } from "@/components/app/team";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: (await getTranslations({ locale, namespace: "app.team" }))("title") };
}

export default function TeamPage() {
  return <Team />;
}
