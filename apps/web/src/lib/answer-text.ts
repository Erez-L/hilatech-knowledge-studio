/** Models put a marker on either side of the full stop. Always shown after it: "within 30 days. [1]". */
export const citationsAfterPunctuation = (text: string) => text.replace(/[ \t]*((?:\[S\d{1,3}\][ \t]*)+)([.,;:!?])(?=\s|$)/g, (_, marks: string, stop: string) => `${stop} ${marks.trim()}`);

const CODE = /([A-Za-z0-9]+(?:-[A-Za-z0-9]+)+)/g;

/**
 * Splits text around short codes such as "ZX-4471", which must stay on one line.
 * Long hyphenated runs, and words without a digit, are ordinary text.
 */
export function splitCodes(text: string): { text: string; code: boolean }[] {
  return text
    .split(CODE)
    .map((part, index) => ({ text: part, code: index % 2 === 1 && part.length <= 24 && /\d/.test(part) }))
    .filter((part) => part.text !== "");
}
