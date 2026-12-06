import { useMemo } from "react";
import { toSummaryHtml } from "@/lib/summary-content";

/** HTML is sanitized by the shared pipeline, including community content. */
export function SummaryReader({ content, fullWidth = false }: { content: string; fullWidth?: boolean }) {
  const html = useMemo(() => toSummaryHtml(content), [content]);
  return content.trim()
    ? <div className={`summary-prose min-w-0 ${fullWidth ? "" : "mx-auto max-w-3xl"}`} dangerouslySetInnerHTML={{ __html: html }} />
    : <p className="text-muted-foreground">Este resumo ainda está vazio.</p>;
}
