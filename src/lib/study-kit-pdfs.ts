import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { StudyPdf } from "@/lib/study-pdfs";

export const kitPdfsKey = (owner: string, kitId: string) =>
  ["study-kit-pdfs", owner, kitId] as const;
export const kitPdfTopic = (pdf: Pick<StudyPdf, "area" | "subject">) => ({
  area: pdf.area ?? "",
  subject: pdf.subject ?? "",
});

async function requireOwner(owner: string) {
  const { data, error } = await supabase.auth.getSession();
  if (error || data.session?.user.id !== owner) {
    throw new Error("A conta mudou. Reabra o kit.");
  }
}

export async function listKitPdfs(
  owner: string,
  kitId: string,
  signal: AbortSignal,
): Promise<StudyPdf[]> {
  await requireOwner(owner);
  const items = new Map<string, StudyPdf>();
  const size = 100;
  for (let start = 0; ; start += size) {
    const { data, error } = await supabase
      .from("study_kit_pdfs")
      .select("pdf:study_pdfs!study_kit_pdfs_pdf_id_fkey(*)")
      .eq("kit_id", kitId)
      .eq("owner_id", owner)
      .order("created_at", { ascending: false })
      .order("pdf_id", { ascending: false })
      .range(start, start + size - 1)
      .abortSignal(signal);
    if (error) throw error;
    for (const row of data) {
      if (row.pdf?.ready && row.pdf.user_id === owner) items.set(row.pdf.id, row.pdf);
    }
    if (data.length < size) {
      await requireOwner(owner);
      return [...items.values()];
    }
  }
}

export function useKitPdfs(owner: string, kitId: string) {
  return useQuery({
    queryKey: kitPdfsKey(owner, kitId),
    queryFn: ({ signal }) => listKitPdfs(owner, kitId, signal),
    enabled: !!owner && !!kitId,
    retry: false,
  });
}

export function kitPdfMigrationMissing(error: unknown) {
  return (
    !!error &&
    typeof error === "object" &&
    "code" in error &&
    ["PGRST205", "PGRST200", "PGRST202", "42P01", "42883"].includes(String(error.code))
  );
}

export async function linkKitPdf(owner: string, kitId: string, pdfId: string) {
  await requireOwner(owner);
  const { data, error } = await supabase.rpc("link_study_kit_pdf", {
    p_kit_id: kitId,
    p_pdf_id: pdfId,
  });
  if (error || data !== true)
    throw new Error("Não foi possível vincular este PDF. Tente novamente.");
  await requireOwner(owner);
}

export async function unlinkKitPdf(owner: string, kitId: string, pdfId: string) {
  await requireOwner(owner);
  const { error } = await supabase
    .from("study_kit_pdfs")
    .delete()
    .eq("owner_id", owner)
    .eq("kit_id", kitId)
    .eq("pdf_id", pdfId);
  if (error) throw new Error("Não foi possível desvincular este PDF. Tente novamente.");
  await requireOwner(owner);
}
