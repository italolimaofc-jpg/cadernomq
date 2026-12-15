import { NotebookBatchDialog } from "@/components/NotebookBatchDialog";
import type { NotebookBank } from "@/lib/notebooks";
import { useSession } from "@/lib/store";

export function SaveNotebookBatch({ bank, ids }: { bank: NotebookBank; ids: readonly string[] }) {
  const userId = useSession().session?.user.id;
  if (!userId || !ids.length) return null;
  return <NotebookBatchDialog key={userId} userId={userId} bank={bank} initialIds={ids} />;
}
