import { Fragment } from "react";
import { parseLegalText, type LegalBlock } from "@/lib/legal";

const INLINE = /(\*\*[^*]+\*\*|[\w.+-]+@[\w-]+\.[\w.-]*\w)/;

/** `**bold**` and email addresses inside one line of text. */
function Inline({ text }: { text: string }) {
  return text.split(INLINE).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (i % 2 === 1) {
      return (
        <a key={i} href={`mailto:${part}`} dir="ltr" className="font-semibold text-foreground underline decoration-border-strong underline-offset-4">
          {part}
        </a>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function Block({ block }: { block: LegalBlock }) {
  switch (block.kind) {
    case "heading":
      return <h2 className="mt-8 text-[1.375rem] font-bold tracking-(--tracking-heading) text-foreground">{block.text}</h2>;
    case "paragraph":
      return (
        <p>
          <Inline text={block.text} />
        </p>
      );
    case "list":
      return (
        <ul className="flex list-disc flex-col gap-3 ps-5">
          {block.items.map((item, i) => (
            <li key={i}>
              <Inline text={item} />
            </li>
          ))}
        </ul>
      );
    case "table":
      return (
        <div className="overflow-x-auto rounded-panel border border-border">
          <table className="w-full min-w-[32rem] border-collapse text-start text-small">
            <thead className="bg-sunken text-foreground">
              <tr>
                {block.head.map((cell, i) => (
                  <th key={i} scope="col" className="px-4 py-3 text-start font-semibold">
                    {cell}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r} className="border-t border-border align-top">
                  {row.map((cell, c) => (
                    <td key={c} className="px-4 py-3">
                      <Inline text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

/** The text of the terms or the privacy policy. It is Hebrew, whatever the language of the interface. */
export function LegalDocument({ source }: { source: string }) {
  return (
    <div lang="he" dir="rtl" className="flex flex-col gap-4 text-start leading-relaxed text-secondary">
      {parseLegalText(source).map((block, i) => (
        <Block key={i} block={block} />
      ))}
    </div>
  );
}
