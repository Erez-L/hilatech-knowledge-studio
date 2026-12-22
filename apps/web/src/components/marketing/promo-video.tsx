import { useLocale, useTranslations } from "next-intl";

/**
 * The 40-second promo. `preload="none"` keeps the 4 MB file off the page until the visitor
 * presses play; until then only the poster image is fetched. The narration is in Hebrew.
 */
export function PromoVideo() {
  const t = useTranslations("promo");
  const locale = useLocale();
  return (
    <section id="video" data-reveal className="page-container pb-(--space-section)">
      <h2 className="type-h2 max-w-[22ch]">{t("title")}</h2>
      <p className="type-lead mt-4 max-w-[40rem]">{t("body")}</p>
      <video
        className="mt-8 aspect-video w-full max-w-[60rem] rounded-panel border border-border bg-black"
        controls
        playsInline
        preload="none"
        poster="/media/promo-40s-poster.jpg"
        aria-label={t("label")}
      >
        <source src="/media/promo-40s.mp4" type="video/mp4" />
        {/* On by default for English readers; Hebrew readers can turn them on in the player. */}
        <track kind="subtitles" srcLang="en" label="English" src="/media/promo-40s.en.vtt" default={locale === "en"} />
      </video>
    </section>
  );
}
