import { normalizeForSearch } from "../text/normalize.ts";

/**
 * Word search next to vector search (hybrid retrieval).
 *
 * PostgreSQL has no Hebrew dictionary, so matching is on plain tokens. What this adds is what an
 * embedding handles badly: exact tokens such as numbers, codes, product names and rare terms. It
 * is weak for Hebrew prose, where a word carries prefixes and inflections; the vector search still
 * carries that.
 */

/** `any` matches a passage holding at least one query word; `all` one holding every meaningful word. */
export type LexicalQuery = { any: string; all: string | null };

const MAX_WORDS = 24;
const STOP_WORDS = new Set(
  (
    "the a an and or of to in on for is are was were be been it its this that these those with as at by from do does did " +
    "what which who whom how when where why can could should would will i we you they our your their my me us not no yes if " +
    "מה מי איך האם כמה מתי איפה היכן למה מדוע של את על עם אם או גם כל זה זו זאת אלה אלו הוא היא הם הן יש אין לא כן אני " +
    "אנחנו אתה אתם כי אשר עד אל רק כדי לפי בין אחרי לפני צריך אפשר ניתן יותר פחות כמו אז"
  ).split(" "),
);
/** Hebrew particles that attach to the start of a word. */
const HEBREW_PREFIX = /^[והבלמשכ]/;
const isHebrew = (word: string) => /^[א-ת]+$/.test(word);

/** A word and the same word with up to two attached particles removed, e.g. "ובהסכם" → "בהסכם", "הסכם". */
function variants(word: string): string[] {
  const out = [word];
  if (!isHebrew(word)) return out;
  let rest = word;
  for (let i = 0; i < 2 && rest.length > 3 && HEBREW_PREFIX.test(rest); i++) {
    rest = rest.slice(1);
    out.push(rest);
  }
  return out;
}

/**
 * The question as PostgreSQL `to_tsquery` text. Words hold letters and digits only, so nothing in
 * the question can act as query syntax. Each word also matches longer words that start with it
 * ("refund" finds "refunds"). Returns null when the question has no usable word.
 */
export function buildLexicalQuery(question: string): LexicalQuery | null {
  const words = [...new Set(normalizeForSearch(question).split(/[^\p{L}\p{N}]+/u))]
    .filter((word) => word.length >= 2 && !STOP_WORDS.has(word))
    .slice(0, MAX_WORDS);
  if (words.length === 0) return null;
  const group = (word: string) => variants(word).map((v) => `${v}:*`).join(" | ");
  // Every meaningful word must appear for a passage to count as evidence on words alone. One
  // short word is not enough to say that.
  const meaningful = words.filter((word) => word.length >= 3 || /\d/.test(word));
  const enough = meaningful.length >= 2 || (meaningful.length === 1 && meaningful[0]!.length >= 4);
  return {
    any: words.map(group).join(" | "),
    all: enough ? meaningful.map((word) => `(${group(word)})`).join(" & ") : null,
  };
}

/** How a passage was found by words: every meaningful word of the question, or only some. */
export type LexicalMatch = "all" | "some";

/**
 * Reciprocal rank fusion of the vector ranking and the word ranking. A passage found by both
 * rises; a passage found by one keeps a place. Each passage appears once and keeps its vector
 * similarity; `lexical` says whether, and how, words found it.
 */
export function fuseRetrieval<T extends { chunkId: string; similarity: number }>(
  byVector: T[],
  byWords: (T & { matchedAll: boolean })[],
  topK: number,
  k = 60,
): (T & { lexical: LexicalMatch | null })[] {
  const fused = new Map<string, { chunk: T; score: number; lexical: LexicalMatch | null }>();
  byVector.forEach((chunk, rank) => fused.set(chunk.chunkId, { chunk, score: 1 / (k + rank + 1), lexical: null }));
  byWords.forEach(({ matchedAll, ...rest }, rank) => {
    const chunk = rest as unknown as T;
    const seen = fused.get(chunk.chunkId);
    const lexical: LexicalMatch = matchedAll ? "all" : "some";
    if (seen) Object.assign(seen, { score: seen.score + 1 / (k + rank + 1), lexical });
    else fused.set(chunk.chunkId, { chunk, score: 1 / (k + rank + 1), lexical });
  });
  return [...fused.values()]
    .sort((x, y) => y.score - x.score || y.chunk.similarity - x.chunk.similarity)
    .slice(0, topK)
    .map(({ chunk, lexical }) => ({ ...chunk, lexical }));
}
