import { Table } from "lucide-react";
import { Marked } from "./Highlighter";
import { RichMessage } from "./RichMessage";
import { parseAssociationColumns } from "./association-columns";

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
export function TextWithTables({ text, hl, field, associationColumns = false }: { text: string; hl: string[]; field: string; associationColumns?: boolean }) {
  if (!hasTable(text)) {
    const layout = associationColumns ? parseAssociationColumns(text) : null;
    if (!layout) return <Marked text={text} hl={hl} field={field} />;
    const renderSlice = (part: { text: string; offset: number }) =>
      <Marked text={part.text} hl={hl} field={field} sourceOffset={part.offset} />;
    return (
      <div className="@container space-y-3">
        {layout.before.text && <p>{renderSlice(layout.before)}</p>}
        <div className="grid min-w-0 grid-cols-1 gap-3 @lg:grid-cols-2" aria-label="Colunas de associação">
          {layout.columns.map((column) => (
            <section key={column.title.offset} className="min-w-0 rounded-lg border border-border bg-muted/25 px-3 py-2.5">
              <h4 className="mb-2 border-b border-border pb-1.5 font-semibold text-foreground">{renderSlice(column.title)}</h4>
              {column.subtitle?.text && <p className="mb-2">{renderSlice(column.subtitle)}</p>}
              <ul className="m-0 list-none space-y-1.5 p-0">
                {column.items.map((item) => <li key={item.offset} className="wrap-anywhere">{renderSlice(item)}</li>)}
              </ul>
            </section>
          ))}
        </div>
        {layout.after.text && <p>{renderSlice(layout.after)}</p>}
      </div>
    );
  }
  return (
    <>
      {splitTables(text).map((part, index) =>
        part.table ? (
          <div key={index} className="not-italic">
            <RichMessage text={part.text} highlight={{ field: `${field}${index}-table`, marks: hl }} />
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
