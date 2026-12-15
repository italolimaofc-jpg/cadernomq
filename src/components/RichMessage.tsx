import { lazy, Suspense } from "react";

const RichMessageMarkdown = lazy(() => import("./RichMessageMarkdown"));

export type TableHighlight = { field: string; marks: string[] };

export function RichMessage(props: { text: string; highlight?: TableHighlight }) {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Carregando conteúdo…</p>}>
      <RichMessageMarkdown {...props} />
    </Suspense>
  );
}
