import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Account } from "@/components/app/account";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: (await getTranslations({ locale, namespace: "app.account" }))("title") };
}

export default function AccountPage() {
  return <Account />;
}
