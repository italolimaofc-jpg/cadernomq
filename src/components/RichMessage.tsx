import { LoadingBlock } from "@/components/ui/skeleton";
import { lazy, Suspense } from "react";

const RichMessageMarkdown = lazy(() => import("./RichMessageMarkdown"));

export type TableHighlight = { field: string; marks: string[] };

export function RichMessage(props: { text: string; highlight?: TableHighlight }) {
  return (
    <Suspense fallback={<LoadingBlock kind="text" label="Carregando conteúdo…" />}>
      <RichMessageMarkdown {...props} />
    </Suspense>
  );
}
