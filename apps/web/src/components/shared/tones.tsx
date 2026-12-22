import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** The four supporting colours. Colour here only helps to tell things apart; the words carry the meaning. */
export const TONES = {
  coral: { solid: "bg-coral", tint: "bg-coral-tint" },
  violet: { solid: "bg-violet", tint: "bg-violet-tint" },
  sun: { solid: "bg-sun", tint: "bg-sun-tint" },
  teal: { solid: "bg-teal", tint: "bg-teal-tint" },
} as const;
export type Tone = keyof typeof TONES;
const ORDER: Tone[] = ["coral", "violet", "sun", "teal"];
export const toneAt = (index: number): Tone => ORDER[Math.max(0, index) % ORDER.length]!;

/** Top of a signed-in screen: its title and purpose on a tinted ground, with a drawing on wider screens. */
export function PageBanner({ tone, title, body, art }: { tone: Tone; title: string; body: ReactNode; art: ReactNode }) {
  return (
    <div className={cn("flex items-center justify-between gap-6 rounded-stage p-5 sm:p-7", TONES[tone].tint)}>
      <div className="min-w-0">
        <h1 className="text-app-title leading-(--leading-heading) font-extrabold tracking-(--tracking-heading)">{title}</h1>
        <p className="mt-2 max-w-[44rem] text-secondary">{body}</p>
      </div>
      <span aria-hidden className="art-bob hidden w-28 shrink-0 sm:block">
        {art}
      </span>
    </div>
  );
}
