import { ArrowUp, Check } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { CSSProperties, ReactNode } from "react";
import type { Locale } from "@/i18n/routing";
import { documents, getPassage } from "@/sample/northstar";
import { FileGlyph } from "@/components/shared/file-glyph";

export function HowItWorks() {
  const t = useTranslations("how");
  const locale = useLocale() as Locale;
  const passage = getPassage("handbook-refund-approval")!;

  const steps: { key: "add" | "ask" | "verify"; tint: string; colour: string; art: ReactNode; vignette: ReactNode }[] = [
    {
      key: "add",
      tint: "bg-violet-tint",
      colour: "var(--violet)",
      art: <AddArt />,
      vignette: (
        <ul className="flex w-full flex-col gap-2">
          {documents.slice(0, 3).map((doc, index) => (
            <li
              key={doc.id}
              className="flex items-center gap-3 rounded-control border border-border bg-surface px-3 py-2.5"
            >
              <FileGlyph kind={doc.kind} />
              <span className="ltr-run truncate-start flex-1 text-start text-label font-medium">{doc.fileName}</span>
              {index < 2 ? (
                <span className="flex shrink-0 items-center gap-1 text-label font-semibold text-success">
                  <Check className="size-3.5" />
                  {t("vignette.ready")}
                </span>
              ) : (
                <span className="flex shrink-0 items-center gap-2 text-label font-medium text-tertiary">
                  <span className="h-1 w-10 overflow-hidden rounded-full bg-hover">
                    <span className="block h-full w-3/5 rounded-full bg-brand" />
                  </span>
                  {t("vignette.reading")}
                </span>
              )}
            </li>
          ))}
        </ul>
      ),
    },
    {
      key: "ask",
      tint: "bg-coral-tint",
      colour: "var(--coral)",
      art: <AskArt />,
      vignette: (
        <div className="flex w-full items-end gap-3 rounded-panel border border-border-strong bg-surface p-3 ps-4 shadow-raised">
          <p className="flex-1 py-2 text-[0.9375rem] leading-snug font-medium">
            {t("vignette.askPlaceholder")}
            <span className="ms-0.5 inline-block h-[1.1em] w-0.5 translate-y-[0.2em] bg-foreground" />
          </p>
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-control bg-accent text-on-accent">
            <ArrowUp className="size-5" />
          </span>
        </div>
      ),
    },
    {
      key: "verify",
      tint: "bg-teal-tint",
      colour: "var(--teal)",
      art: <VerifyArt />,
      vignette: (
        <div className="paper w-full p-4">
          <div className="mb-2 flex items-center justify-between gap-3 border-b border-border pb-2">
            <span className="truncate-start text-label font-semibold">{t("vignette.verifyLocator")}</span>
            <span className="type-meta inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-accent font-medium text-on-accent">
              2
            </span>
          </div>
          <p className="text-label leading-[1.7] text-secondary">
            <mark className="mark-evidence">{passage.evidence[locale]}</mark>
          </p>
        </div>
      ),
    },
  ];

  return (
    <section id="how-it-works" className="page-container py-(--space-section)">
      <h2 data-reveal className="type-h2 max-w-[22ch]">{t("title")}</h2>
      <ol data-reveal="stagger" className="mt-14 grid gap-6 lg:grid-cols-3">
        {steps.map((step, index) => (
          <li
            key={step.key}
            style={{ "--card-colour": step.colour } as CSSProperties}
            className={`colour-card flex min-w-0 flex-col rounded-stage border-2 border-outline p-6 sm:p-7 ${step.tint}`}
          >
            <div className="flex items-center justify-between gap-4">
              <span className="type-meta text-secondary" aria-hidden>
                {String(index + 1).padStart(2, "0")}
              </span>
              <span aria-hidden className="decor-bob block w-20" data-late={index === 1 || undefined}>
                {step.art}
              </span>
            </div>
            <div aria-hidden className="flex min-w-0 items-center py-6 lg:h-52">
              {step.vignette}
            </div>
            <h3 className="type-h3">{t(`steps.${step.key}.title`)}</h3>
            <p className="mt-3 max-w-[34ch] text-secondary">{t(`steps.${step.key}.body`)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const artProps = {
  viewBox: "0 0 96 72",
  fill: "none",
  stroke: "var(--ink-800)",
  strokeWidth: 2.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

function AddArt() {
  return (
    <svg {...artProps}>
      <rect x="16" y="30" width="64" height="36" rx="7" fill="var(--sun)" />
      <path d="M16 37v-7a5 5 0 0 1 5-5h18l7 7" />
      <rect x="35" y="4" width="26" height="33" rx="4" fill="var(--violet)" />
      <path d="M41 14h14M41 21h14M41 28h8" stroke="#fff" />
    </svg>
  );
}

function AskArt() {
  return (
    <svg {...artProps}>
      <path d="M12 8h48a7 7 0 0 1 7 7v20a7 7 0 0 1-7 7H32L20 52V42h-8a7 7 0 0 1-7-7V15a7 7 0 0 1 7-7z" fill="var(--coral)" />
      <path d="M30 21a6 6 0 1 1 8.5 5.5c-1.6.8-2.5 2-2.5 3.8" />
      <circle cx="36" cy="35" r="1.2" fill="var(--ink-800)" />
      <rect x="56" y="40" width="34" height="26" rx="7" fill="var(--lime-400)" />
      <path d="M63 49h20M63 57h12" />
    </svg>
  );
}

function VerifyArt() {
  return (
    <svg {...artProps}>
      <rect x="12" y="4" width="46" height="62" rx="5" fill="#fff" />
      <rect x="19" y="31" width="32" height="9" rx="3" fill="var(--lime-400)" stroke="none" />
      <path d="M20 16h30M20 25h30M20 47h30M20 56h18" />
      <circle cx="66" cy="40" r="15" fill="var(--teal)" fillOpacity="0.85" />
      <path d="M77 51l12 12" strokeWidth="5" />
      <path d="M59 40l5 5 9-10" />
    </svg>
  );
}
