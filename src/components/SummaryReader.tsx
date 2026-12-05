import { useMemo } from "react";
import { toSummaryHtml } from "@/lib/summary-content";

/** HTML is sanitized by the shared pipeline, including community content. */
export function SummaryReader({ content }: { content: string }) {
  const html = useMemo(() => toSummaryHtml(content), [content]);
  return content.trim()
    ? <div className="summary-prose mx-auto min-w-0 max-w-3xl" dangerouslySetInnerHTML={{ __html: html }} />
    : <p className="text-muted-foreground">Este resumo ainda está vazio.</p>;
}
