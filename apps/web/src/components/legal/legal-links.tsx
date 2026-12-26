"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useLegalVersion } from "./use-legal";

/** Links to the terms and the privacy policy, as items of a list. Nothing while they are switched off. */
export function LegalLinks({ className }: { className?: string }) {
  const t = useTranslations("legal");
  if (!useLegalVersion()) return null;
  return (["terms", "privacy"] as const).map((kind) => (
    <li key={kind}>
      <Link href={`/${kind}`} className={className}>
        {t(kind)}
      </Link>
    </li>
  ));
}

/** The links at the bottom of the sign-in pages. The whole line is left out while they are off. */
export function LegalFooter() {
  if (!useLegalVersion()) return null;
  return (
    <footer className="px-(--gutter) pb-6">
      <ul className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-label text-secondary">
        <LegalLinks className="hover:text-foreground" />
      </ul>
    </footer>
  );
}

/** Under the contact form: what the details are for, and where the policy is. */
export function ContactPrivacyNote({ className }: { className?: string }) {
  const t = useTranslations("legal");
  if (!useLegalVersion()) return null;
  return (
    <p className={className}>
      {t.rich("contactNote", {
        privacy: (text) => (
          <Link href="/privacy" className="font-semibold underline underline-offset-4">
            {text}
          </Link>
        ),
      })}
    </p>
  );
}
