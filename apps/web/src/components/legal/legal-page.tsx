import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { MarketingFooter } from "@/components/marketing/marketing-footer";
import { MarketingHeader } from "@/components/marketing/marketing-header";
import { getLegalPages, type LegalKind } from "@/server/legal";
import { LegalDocument } from "./legal-document";

/** /terms and /privacy. 404 while they are switched off. */
export async function LegalPage({ kind, locale }: { kind: LegalKind; locale: string }) {
  setRequestLocale(locale);
  const legal = getLegalPages();
  if (!legal) notFound();
  const t = await getTranslations({ locale, namespace: "legal" });
  const common = await getTranslations({ locale, namespace: "common" });
  return (
    <>
      <a
        href="#main"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:start-4 focus-visible:top-4 focus-visible:z-50 focus-visible:rounded-control focus-visible:bg-primary focus-visible:px-4 focus-visible:py-3 focus-visible:font-semibold focus-visible:text-on-primary"
      >
        {common("skipToContent")}
      </a>
      <MarketingHeader standalone />
      <main id="main" className="page-container py-(--space-section)">
        <div className="mx-auto max-w-[46rem]">
          <h1 className="type-h2">{t(kind)}</h1>
          {legal.draft && (
            <p role="note" className="mt-5 rounded-control border border-border-strong bg-surface px-4 py-3 text-small font-semibold">
              {t("draftNotice")}
            </p>
          )}
          {locale !== "he" && <p className="mt-5 rounded-control border border-border-strong bg-surface px-4 py-3 text-small text-secondary">{t("hebrewOnly")}</p>}
          <div className="mt-8">
            <LegalDocument source={legal.texts[kind]} />
          </div>
        </div>
      </main>
      <MarketingFooter standalone />
    </>
  );
}
