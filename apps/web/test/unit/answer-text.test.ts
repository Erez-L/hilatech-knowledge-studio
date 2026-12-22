import { describe, expect, it } from "vitest";
import { citationsAfterPunctuation, splitCodes } from "../../src/lib/answer-text.ts";

describe("source numbers and punctuation", () => {
  it("puts every marker after the punctuation mark", () => {
    expect(citationsAfterPunctuation("Within 30 days [S1].")).toBe("Within 30 days. [S1]");
    expect(citationsAfterPunctuation("תוך 30 יום [S1][S2]. אחר כך [S3], לא.")).toBe("תוך 30 יום. [S1][S2] אחר כך, [S3] לא.");
  });
  it("leaves text that is already in order alone", () => {
    for (const text of ["Within 30 days. [S1]", "Costs [S1] .5 more", "One [S1]\n. two", "No markers."]) expect(citationsAfterPunctuation(text)).toBe(text);
  });
});

describe("codes that stay on one line", () => {
  const codes = (text: string) => splitCodes(text).filter((part) => part.code).map((part) => part.text);
  it("finds short codes and loses no text", () => {
    const text = "דגם ZX-4471 חדש";
    expect(codes(text)).toEqual(["ZX-4471"]);
    expect(splitCodes(text).map((part) => part.text).join("")).toBe(text);
  });
  it("lets ordinary hyphenated words and long runs wrap", () => {
    expect(codes("a well-known case")).toEqual([]);
    expect(codes("aaaaaaaaaaaaaaa-bbbbbbbbbbbbbbb-1")).toEqual([]);
  });
});
