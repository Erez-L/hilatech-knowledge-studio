import { Fragment } from "react";
import { splitCodes } from "@/lib/answer-text";

/** Text in which short codes such as "ZX-4471" stay on one line and read left to right. */
export function KeepTogether({ text }: { text: string }) {
  return splitCodes(text).map((part, index) =>
    part.code ? (
      <bdi key={index} dir="ltr" className="whitespace-nowrap">
        {part.text}
      </bdi>
    ) : (
      <Fragment key={index}>{part.text}</Fragment>
    ),
  );
}
