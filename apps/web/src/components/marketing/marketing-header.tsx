"use client";

import { Menu } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Link } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/cn";
import { MAIN_SITE_URL } from "@/lib/main-site";
import { LanguageSwitcher } from "@/components/shared/language-switcher";
import { Logo } from "@/components/shared/logo";
import { ThemeSwitcher } from "@/components/shared/theme-switcher";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTrigger } from "@/components/ui/sheet";

const sections = [
  { key: "product", href: "#product" },
  { key: "how", href: "#how-it-works" },
  { key: "useCases", href: "#use-cases" },
  { key: "contact", href: "#contact" },
] as const;

/**
 * `standalone` is for pages other than the landing page: the section links then point back to
 * the landing page's sections instead of to anchors that do not exist on the current page.
 */
export function MarketingHeader({ standalone = false }: { standalone?: boolean }) {
  const t = useTranslations("nav");
  const footer = useTranslations("footer");
  const locale = useLocale();
  const sectionHref = (hash: string) => (standalone ? `/${locale}${hash}` : hash);
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  // The public pages are the same for everyone; whether this visitor has a session is asked afterwards.
  useEffect(() => {
    let current = true;
    authClient
      .getSession()
      .then(({ data }) => current && setSignedIn(Boolean(data)))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);
  const account = signedIn ? ({ href: "/app", label: t("openApp") } as const) : ({ href: "/sign-in", label: t("signIn") } as const);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      data-scrolled={scrolled || undefined}
      className={cn(
        "sticky top-0 z-30 border-b border-transparent transition-[background-color,border-color,backdrop-filter] duration-200",
        "data-scrolled:border-border data-scrolled:bg-background/85 data-scrolled:backdrop-blur-md",
      )}
    >
      <div className="page-container flex h-18 items-center justify-between gap-4">
        <Link href="/" className="shrink-0 rounded-control">
          <Logo />
        </Link>

        <nav aria-label={t("label")} className="hidden wide:block">
          <ul className="flex items-center gap-1">
            {sections.slice(0, 3).map((item) => (
              <li key={item.key}>
                <a href={sectionHref(item.href)} className={navLinkClass}>
                  {t(item.key)}
                </a>
              </li>
            ))}
            <li>
              <Link href="/demo" className={navLinkClass}>
                {t("demo")}
              </Link>
            </li>
            <li>
              <Link href="/help" className={navLinkClass}>
                {t("help")}
              </Link>
            </li>
            <li>
              <a href={sectionHref("#contact")} className={navLinkClass}>
                {t("contact")}
              </a>
            </li>
          </ul>
        </nav>

        <div className="flex items-center gap-1">
          <LanguageSwitcher className="hidden sm:inline-flex" />
          <ThemeSwitcher className="hidden sm:inline-flex" />
          <Link href={account.href} className={cn(navLinkClass, "hidden sm:inline-flex")}>
            {account.label}
          </Link>
          <Button asChild className="ms-2 hidden sm:inline-flex">
            <Link href="/demo">{t("cta")}</Link>
          </Button>

          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="wide:hidden" aria-label={t("openMenu")}>
                <Menu aria-hidden />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="top"
              title={t("menuTitle")}
              closeLabel={t("closeMenu")}
              headerExtra={
                <>
                  <LanguageSwitcher />
                  <ThemeSwitcher />
                </>
              }
            >
              <nav aria-label={t("label")} className="px-5 pt-2 pb-6">
                <ul className="flex flex-col">
                  {[...sections.slice(0, 3), { key: "contact" as const, href: "#contact" }].map((item) => (
                    <li key={item.key} className="border-b border-border">
                      <SheetClose asChild>
                        <a href={sectionHref(item.href)} className="flex min-h-14 items-center text-[1.375rem] font-bold tracking-(--tracking-heading)">
                          {t(item.key)}
                        </a>
                      </SheetClose>
                    </li>
                  ))}
                  <li className="border-b border-border">
                    <SheetClose asChild>
                      <Link href="/help" className="flex min-h-14 items-center text-[1.375rem] font-bold tracking-(--tracking-heading)">
                        {t("help")}
                      </Link>
                    </SheetClose>
                  </li>
                  <li className="border-b border-border">
                    <a href={MAIN_SITE_URL} className="flex min-h-14 items-center text-[1.375rem] font-bold tracking-(--tracking-heading)">
                      {footer("mainSite")}
                    </a>
                  </li>
                </ul>
                <Button asChild size="lg" className="mt-6 w-full">
                  <Link href="/demo">{t("cta")}</Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="mt-3 w-full">
                  <Link href={account.href}>{account.label}</Link>
                </Button>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}

const navLinkClass =
  "inline-flex h-11 items-center whitespace-nowrap rounded-control px-3 max-xl:px-2 text-small font-semibold text-secondary transition-colors hover:text-foreground";
