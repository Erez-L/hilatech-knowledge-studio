import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SignInForm } from "@/components/auth/auth-forms";
import { redirectSignedIn } from "@/server/redirect-signed-in";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: (await getTranslations({ locale, namespace: "auth" }))("signInTitle"), robots: { index: false } };
}

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ account?: string | string[] }> };

export default async function Page({ params, searchParams }: Props) {
  await redirectSignedIn((await params).locale);
  // Where the browser lands after an account was deleted.
  return <SignInForm accountDeleted={(await searchParams).account === "deleted"} />;
}
