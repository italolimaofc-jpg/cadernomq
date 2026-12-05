import { Table } from "lucide-react";
import { Marked } from "./Highlighter";
import { RichMessage } from "./RichMessage";

const isRow = (l: string) => /^\s*\|.*\|\s*$/.test(l);

/** Splits text into plain parts and markdown table blocks. */
export function splitTables(text: string) {
  const out: { table: boolean; text: string }[] = [];
  for (const line of text.split("\n")) {
    const t = isRow(line), last = out[out.length - 1];
    if (last && last.table === t) last.text += "\n" + line;
    else out.push({ table: t, text: line });
  }
  return out;
}

export const hasTable = (text?: string | null) => !!text && text.split("\n").some(isRow);

/** Plain text with highlights; markdown tables rendered visually. */
export function TextWithTables({ text, hl, field }: { text: string; hl: string[]; field: string }) {
  if (!hasTable(text)) return <Marked text={text} hl={hl} field={field} />;
  return (
    <>
      {splitTables(text).map((part, index) =>
        part.table ? (
          <div key={index} className="not-italic">
            <RichMessage text={part.text} />
          </div>
        ) : (
          <Marked key={index} text={part.text.replace(/^\n+|\n+$/g, "")} hl={hl} field={`${field}${index}`} />
        ),
      )}
    </>
  );
}

export const TABLE_TEMPLATE = "\n| Parâmetro | Resultado | Referência |\n| --- | --- | --- |\n| Hb | 10 g/dL | 12–16 g/dL |\n| Leucócitos | 12.000 | 4.000–11.000 |\n";

export function InsertTableButton({ onInsert }: { onInsert: (t: string) => void }) {
  return (
    <button type="button" className="chip mt-1 inline-flex items-center gap-1 text-xs" onClick={() => onInsert(TABLE_TEMPLATE)}>
      <Table className="h-3.5 w-3.5" /> Inserir tabela
    </button>
  );
}
