import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { HeroDecor } from "./hero-decor";
import { HeroVisual } from "./hero-visual";
import { Aurora } from "./motion";

export function HeroSection() {
  const t = useTranslations("hero");
  return (
    <section className="relative overflow-x-clip">
      <Aurora />
      <div aria-hidden className="ruled-ground absolute inset-0 -top-18 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
      <div className="page-container relative grid items-center gap-x-12 gap-y-14 pt-12 pb-(--space-section) sm:pt-16 wide:grid-cols-[minmax(0,13fr)_minmax(0,12fr)] wide:pt-20">
        <div className="hero-rise max-w-[40rem]">
          <h1 className="type-display">
            {t.rich("title", { hl: (chunks) => <span className="title-mark">{chunks}</span> })}
          </h1>
          <p className="type-lead mt-6 max-w-[34rem]">{t("body")}</p>
          <div className="mt-10 flex flex-wrap gap-3">
            <Button asChild size="lg" className="cta-pop bg-coral text-on-colour hover:bg-coral">
              <Link href="/demo">{t("primary")}</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <a href="#product">{t("secondary")}</a>
            </Button>
          </div>
        </div>
        <div className="relative isolate">
          <HeroDecor />
          <div className="hero-float">
            <HeroVisual />
          </div>
        </div>
      </div>
    </section>
  );
}
