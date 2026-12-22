import { cn } from "@/lib/cn";

const GROUND = { pdf: "bg-coral-tint", docx: "bg-violet-tint", txt: "bg-teal-tint" } as const;

/** File-type indicator: a small page with the extension set in mono, on a ground per type. */
export function FileGlyph({ kind, className }: { kind: "pdf" | "docx" | "txt"; className?: string }) {
  return (
    <span
      dir="ltr"
      className={cn(
        "type-meta inline-flex h-8 w-7 shrink-0 items-end justify-center rounded-paper border border-border-strong pb-1 text-[0.5625rem] font-medium uppercase tracking-normal text-foreground",
        GROUND[kind],
        "[clip-path:polygon(0_0,calc(100%-7px)_0,100%_7px,100%_100%,0_100%)]",
        className,
      )}
      aria-hidden
    >
      {kind}
    </span>
  );
}
