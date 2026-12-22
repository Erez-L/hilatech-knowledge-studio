/**
 * Coloured shapes behind the hero illustration: a sun, two document sheets and
 * two soft grounds. Decoration only, hidden from assistive technology.
 */
export function HeroDecor() {
  return (
    <div aria-hidden className="absolute inset-0 -z-10 hidden sm:block">
      <span className="decor -end-6 bottom-6 size-64 rounded-full bg-teal-tint" />
      <span className="decor start-[38%] -top-4 size-24 rotate-12 rounded-[1.5rem] bg-violet-tint" />
      <svg viewBox="0 0 200 200" className="decor decor-spin -top-16 start-[2%] size-44">
        <g fill="none" stroke="var(--sun)" strokeWidth="9" strokeLinecap="round">
          <path d="M100 14v26M100 160v26M14 100h26M160 100h26M39 39l18 18M143 143l18 18M161 39l-18 18M57 143l-18 18" />
        </g>
        <circle cx="100" cy="100" r="34" fill="var(--sun)" />
      </svg>
      <Sheet className="decor-bob -end-10 -top-14 -rotate-[8deg] bg-violet" label="PDF" light />
      <Sheet className="decor-bob -end-14 bottom-[26%] rotate-6 bg-coral" label="DOCX" late />
    </div>
  );
}

function Sheet({ className, label, light, late }: { className: string; label: string; light?: boolean; late?: boolean }) {
  const line = light ? "bg-white" : "bg-on-colour";
  return (
    <span
      data-late={late || undefined}
      className={`decor flex h-36 w-28 flex-col gap-2 rounded-xl p-4 shadow-raised ${className}`}
    >
      <span className={`h-2 rounded-full ${line}`} />
      <span className={`h-2 w-4/5 rounded-full opacity-60 ${line}`} />
      <span className={`h-2 w-3/5 rounded-full opacity-60 ${line}`} />
      <span className={`mt-auto font-mono text-[0.6875rem] ${light ? "text-white" : "text-on-colour"}`}>{label}</span>
    </span>
  );
}
