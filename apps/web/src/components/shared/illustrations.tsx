/** Small line drawings in the brand's supporting colours. Decoration only: hidden from assistive technology. */
const artProps = {
  viewBox: "0 0 96 72",
  fill: "none",
  stroke: "var(--ink-800)",
  strokeWidth: 2.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export function AddArt() {
  return (
    <svg {...artProps} aria-hidden>
      <rect x="16" y="30" width="64" height="36" rx="7" fill="var(--sun)" />
      <path d="M16 37v-7a5 5 0 0 1 5-5h18l7 7" />
      <rect x="35" y="4" width="26" height="33" rx="4" fill="var(--violet)" />
      <path d="M41 14h14M41 21h14M41 28h8" stroke="#fff" />
    </svg>
  );
}

export function AskArt() {
  return (
    <svg {...artProps} aria-hidden>
      <path d="M12 8h48a7 7 0 0 1 7 7v20a7 7 0 0 1-7 7H32L20 52V42h-8a7 7 0 0 1-7-7V15a7 7 0 0 1 7-7z" fill="var(--coral)" />
      <path d="M30 21a6 6 0 1 1 8.5 5.5c-1.6.8-2.5 2-2.5 3.8" />
      <circle cx="36" cy="35" r="1.2" fill="var(--ink-800)" />
      <rect x="56" y="40" width="34" height="26" rx="7" fill="var(--lime-400)" />
      <path d="M63 49h20M63 57h12" />
    </svg>
  );
}

export function VerifyArt() {
  return (
    <svg {...artProps} aria-hidden>
      <rect x="12" y="4" width="46" height="62" rx="5" fill="#fff" />
      <rect x="19" y="31" width="32" height="9" rx="3" fill="var(--lime-400)" stroke="none" />
      <path d="M20 16h30M20 25h30M20 47h30M20 56h18" />
      <circle cx="66" cy="40" r="15" fill="var(--teal)" fillOpacity="0.85" />
      <path d="M77 51l12 12" strokeWidth="5" />
      <path d="M59 40l5 5 9-10" />
    </svg>
  );
}

export function TeamArt() {
  return (
    <svg {...artProps} aria-hidden>
      <path d="M4 66c0-11 7-18 16-18s16 7 16 18z" fill="var(--violet)" />
      <circle cx="20" cy="36" r="9" fill="#fff" />
      <path d="M60 66c0-11 7-18 16-18s16 7 16 18z" fill="var(--teal)" />
      <circle cx="76" cy="36" r="9" fill="#fff" />
      <path d="M27 66c0-15 9-24 21-24s21 9 21 24z" fill="var(--coral)" />
      <circle cx="48" cy="26" r="12" fill="var(--sun)" />
      <path d="M44 26c1.5 3 6.5 3 8 0" />
    </svg>
  );
}

export function LostArt() {
  return (
    <svg {...artProps} aria-hidden>
      <path d="M22 6h30l16 16v44H22z" fill="#fff" />
      <path d="M52 6v16h16" fill="var(--violet)" />
      <circle cx="37" cy="36" r="1.6" fill="var(--ink-800)" />
      <circle cx="53" cy="36" r="1.6" fill="var(--ink-800)" />
      <path d="M38 50c3-4 11-4 14 0" />
      <circle cx="78" cy="14" r="8" fill="var(--sun)" />
      <rect x="4" y="46" width="14" height="14" rx="4" fill="var(--coral)" />
    </svg>
  );
}
