import { BookOpenText, Headset, UserRoundPlus, Workflow } from "lucide-react";
import { useTranslations } from "next-intl";
import type { CSSProperties } from "react";

const items = [
  { key: "support", icon: Headset, colour: "var(--coral)", bar: "bg-coral", tint: "bg-coral-tint" },
  { key: "hr", icon: UserRoundPlus, colour: "var(--violet)", bar: "bg-violet", tint: "bg-violet-tint" },
  { key: "ops", icon: Workflow, colour: "var(--sun)", bar: "bg-sun", tint: "bg-sun-tint" },
  { key: "docs", icon: BookOpenText, colour: "var(--teal)", bar: "bg-teal", tint: "bg-teal-tint" },
] as const;

/** One card per team, each with its own colour: who asks, and a question they might ask. */
export function UseCases() {
  const t = useTranslations("useCases");
  return (
    <section id="use-cases" className="border-y border-border bg-surface">
      <div className="page-container py-(--space-section)">
        <div data-reveal="stagger" className="grid gap-4 wide:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] wide:items-end">
          <h2 className="type-h2 max-w-[20ch]">{t("title")}</h2>
          <p className="type-lead max-w-[32rem]">{t("body")}</p>
        </div>

        <ul data-reveal="stagger" className="mt-14 grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
          {items.map(({ key, icon: Icon, colour, bar, tint }) => (
            <li
              key={key}
              style={{ "--card-colour": colour } as CSSProperties}
              className="colour-card flex flex-col overflow-hidden rounded-stage border-2 border-outline bg-background"
            >
              <span aria-hidden className={`block h-3 ${bar}`} />
              <div className="flex flex-1 flex-col gap-4 p-6">
                <h3 className="flex items-center gap-3 text-[1.25rem] leading-tight font-bold tracking-(--tracking-heading)">
                  <span aria-hidden className={`inline-flex size-11 shrink-0 items-center justify-center rounded-xl border-2 border-outline text-on-colour ${bar}`}>
                    <Icon className="size-5" />
                  </span>
                  {t(`items.${key}.team`)}
                </h3>
                <p className="text-secondary">{t(`items.${key}.body`)}</p>
                <p className={`mt-auto rounded-panel rounded-ee-sm px-4 py-3 font-semibold ${tint}`}>
                  <span className="sr-only">{t("questionHeader")}: </span>
                  {t(`items.${key}.question`)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
