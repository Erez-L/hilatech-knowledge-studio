import { AppError } from "@hilatech-ks/shared";
import { orderColumns, type PdfTextItem } from "./extract.ts";
import { loadPdfLibrary } from "./pdf-library.ts";

/** A rectangle on a page, as fractions of the page's width and height, from its top-left corner. */
export type PageRect = { x: number; y: number; width: number; height: number };

/** A text item with its box in page fractions. */
export type PlacedItem = { str: string; rect: PageRect };

/** Letters and digits only, lowercased: what a passage and a page are compared by. */
const key = (text: string) => text.normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();

const ANCHOR = 14;

/**
 * Where a passage sits on a page, as rectangles to draw over the page image.
 *
 * The passage is the document's own extracted text, so it is found by comparing letters and
 * digits only: spaces, line breaks and punctuation differ between a page's items and the stored
 * passage. A passage that continues from the previous page or onto the next one matches only in
 * part, so it is matched run by run: a run of the passage is looked up on the page and extended
 * for as long as the two agree. Items are covered in proportion to the letters matched in them,
 * from the right for right-to-left text. Rectangles on one line are merged.
 *
 * Returns an empty list when nothing can be found (a scanned page has no text items).
 */
export function locatePassage(items: PlacedItem[], passage: string): PageRect[] {
  const owners: number[] = []; // for each letter of the page, the item it belongs to
  const offsets: number[] = []; // and its position inside that item's letters
  const lengths: number[] = [];
  let page = "";
  items.forEach((item, index) => {
    const letters = key(item.str);
    lengths.push(letters.length);
    for (let i = 0; i < letters.length; i++) {
      owners.push(index);
      offsets.push(i);
    }
    page += letters;
  });
  const wanted = key(passage);
  if (page.length === 0 || wanted.length === 0) return [];

  const covered = new Map<number, { from: number; to: number }>();
  const mark = (start: number, end: number) => {
    for (let p = start; p < end; p++) {
      const index = owners[p]!;
      const offset = offsets[p]!;
      const seen = covered.get(index);
      if (seen) Object.assign(seen, { from: Math.min(seen.from, offset), to: Math.max(seen.to, offset + 1) });
      else covered.set(index, { from: offset, to: offset + 1 });
    }
  };
  const anchor = Math.min(ANCHOR, wanted.length);
  let at = 0;
  let pageFrom = 0;
  while (at + anchor <= wanted.length) {
    const piece = wanted.slice(at, at + anchor);
    let found = page.indexOf(piece, pageFrom);
    if (found === -1) found = page.indexOf(piece);
    if (found === -1) {
      at += Math.ceil(anchor / 2);
      continue;
    }
    let length = anchor;
    while (at + length < wanted.length && found + length < page.length && wanted[at + length] === page[found + length]) length++;
    mark(found, found + length);
    at += length;
    pageFrom = found + length;
  }

  const rects: PageRect[] = [];
  for (const [index, range] of [...covered].sort(([p], [q]) => p - q)) {
    const item = items[index]!;
    const total = lengths[index]!;
    const rightToLeft = /[֐-׿؀-ۿ]/.test(item.str);
    const start = range.from / total;
    const end = range.to / total;
    const x = rightToLeft ? item.rect.x + item.rect.width * (1 - end) : item.rect.x + item.rect.width * start;
    const rect = { x, y: item.rect.y, width: item.rect.width * (end - start), height: item.rect.height };
    const last = rects.at(-1);
    const sameLine = last && Math.abs(last.y - rect.y) < Math.min(last.height, rect.height) * 0.6;
    const near = last && rect.x <= last.x + last.width + rect.height * 1.5 && last.x <= rect.x + rect.width + rect.height * 1.5;
    if (last && sameLine && near) {
      const right = Math.max(last.x + last.width, rect.x + rect.width);
      const bottom = Math.max(last.y + last.height, rect.y + rect.height);
      last.x = Math.min(last.x, rect.x);
      last.y = Math.min(last.y, rect.y);
      last.width = right - last.x;
      last.height = bottom - last.y;
    } else rects.push(rect);
  }
  const round = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 10_000) / 10_000;
  return rects.map((rect) => ({ x: round(rect.x), y: round(rect.y), width: round(rect.width), height: round(rect.height) }));
}

/** Rectangles covering `passage` on one page of a PDF. Empty when the page has no matching text. */
export async function locatePassageOnPdfPage(bytes: Uint8Array, pageNumber: number, passage: string): Promise<PageRect[]> {
  const { getDocumentProxy } = await loadPdfLibrary();
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes));
  } catch (error) {
    throw new AppError("extraction_failed", "The page could not be read", { cause: error });
  }
  try {
    if (pageNumber > pdf.numPages) return [];
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = orderColumns(content.items.flatMap((item) => ("str" in item ? [item as PdfTextItem] : [])));
    const placed = items.flatMap((item): PlacedItem[] => {
      const [, , c = 0, d = 0, x = 0, y = 0] = item.transform;
      const size = Math.hypot(c, d) || item.height || 1;
      if (item.str.trim().length === 0 || item.width <= 0) return [];
      // The baseline sits about a fifth of the font size above the bottom of the line box.
      const [x1, y1] = viewport.convertToViewportPoint(x, y - size * 0.22) as [number, number];
      const [x2, y2] = viewport.convertToViewportPoint(x + item.width, y + size * 0.82) as [number, number];
      return [{
        str: item.str,
        rect: {
          x: Math.min(x1, x2) / viewport.width,
          y: Math.min(y1, y2) / viewport.height,
          width: Math.abs(x2 - x1) / viewport.width,
          height: Math.abs(y2 - y1) / viewport.height,
        },
      }];
    });
    return locatePassage(placed, passage);
  } catch (error) {
    throw new AppError("extraction_failed", "The page could not be read", { cause: error });
  } finally {
    await pdf.loadingTask.destroy().catch(() => {});
  }
}
