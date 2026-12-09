import { lazy, Suspense } from "react";

const RichMessageMarkdown = lazy(() => import("./RichMessageMarkdown"));

export function RichMessage({ text }: { text: string }) {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Carregando conteúdo…</p>}>
      <RichMessageMarkdown text={text} />
    </Suspense>
  );
}
