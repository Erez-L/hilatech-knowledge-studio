import { useTranslations } from "next-intl";
import { ContactForm } from "./contact-form";

export function ContactSection() {
  const t = useTranslations("contact");
  return (
    <section id="contact" data-spotlight className="relative overflow-hidden bg-stage text-on-stage">
      <div aria-hidden className="hidden wide:block">
        <span className="decor decor-bob start-[4%] bottom-10 size-16 rotate-12 rounded-2xl bg-coral" />
        <span className="decor decor-bob start-[12%] bottom-24 size-8 rounded-full bg-sun" data-late />
        <span className="decor decor-bob start-[9%] bottom-2 size-10 -rotate-6 rounded-xl bg-violet" data-late />
      </div>
      <div data-reveal="stagger" className="page-container grid gap-x-16 gap-y-10 py-(--space-section) wide:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div>
          <h2 className="type-h2 max-w-[18ch]">{t("title")}</h2>
          <p className="type-lead mt-5 max-w-[30rem] text-on-stage-muted!">{t("body")}</p>
        </div>
        <ContactForm />
      </div>
    </section>
  );
}
