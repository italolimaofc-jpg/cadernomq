import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export const STUDY_PDF_LIMIT = 20 * 1024 * 1024;
export const STUDY_PDF_BATCH = 40;
const BUCKET = "caderno-study-pdfs";
export type StudyPdfScope = { area: string; subject?: string | undefined };
export const studyPdfTopicsKey = (owner?: string | null) => ["study-pdf-topics", owner] as const;
export type StudyPdf = Database["public"]["Tables"]["study_pdfs"]["Row"];
export type PdfDetails = { title: string; area: string | null; subject: string | null };
export type PdfUpload = { id: string; size_bytes: number } & Partial<StudyPdf>;

export async function validateStudyPdf(file: File) {
  if (file.size < 5 || file.size > STUDY_PDF_LIMIT) {
    throw new Error("Selecione um PDF de até 20 MB.");
  }
  if (file.type !== "application/pdf" && !(!file.type && /\.pdf$/i.test(file.name))) {
    throw new Error("Selecione um arquivo PDF.");
  }
  const firstBytes = await file.slice(0, 5).text();
  if (firstBytes !== "%PDF-") throw new Error("O conteúdo deste arquivo não parece ser um PDF.");
}

export function suggestPdfTitle(fileName: string) {
  return (
    fileName
      .replace(/\.pdf$/i, "")
      .trim()
      .slice(0, 180) || "Documento sem título"
  );
}
function filePath(owner: string, id: string) {
  return `${owner}/${id}.pdf`;
}
async function assertOwner(owner: string) {
  if ((await supabase.auth.getSession()).data.session?.user.id !== owner) {
    throw new Error("A sessão mudou. Reabra a biblioteca de arquivos.");
  }
}

export async function listStudyPdfs(
  owner: string,
  page: number,
  signal: AbortSignal,
  scope?: StudyPdfScope,
): Promise<{ rows: StudyPdf[]; next: number | undefined }> {
  await assertOwner(owner);
  const first = page * STUDY_PDF_BATCH;
  let query = supabase.from("study_pdfs").select("*").eq("user_id", owner);
  if (scope?.area) query = query.eq("area", scope.area);
  if (scope?.subject) query = query.eq("subject", scope.subject);
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(first, first + STUDY_PDF_BATCH)
    .abortSignal(signal);
  if (error) throw error;
  await assertOwner(owner);
  return {
    rows: data.slice(0, STUDY_PDF_BATCH),
    next: data.length > STUDY_PDF_BATCH ? page + 1 : undefined,
  };
}

/** A galeria carrega só os vínculos; nenhum PDF ou título de arquivo. */
export async function listStudyPdfTopics(owner: string, signal: AbortSignal) {
  await assertOwner(owner);
  const topics: { area: string; subject: string }[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase
      .from("study_pdfs")
      .select("area,subject")
      .eq("user_id", owner)
      .not("area", "is", null)
      .order("id")
      .range(offset, offset + 499)
      .abortSignal(signal);
    if (error) {
      if (isStudyPdfNotInstalled(error)) return [];
      throw error;
    }
    for (const row of data)
      if (row.area) topics.push({ area: row.area, subject: row.subject ?? "" });
    if (data.length < 500) {
      await assertOwner(owner);
      return topics;
    }
  }
}

export async function reserveStudyPdf(owner: string, upload: PdfUpload, detail: PdfDetails) {
  await assertOwner(owner);
  const { error } = await supabase.from("study_pdfs").insert({
    id: upload.id,
    user_id: owner,
    title: detail.title.trim(),
    area: detail.area,
    subject: detail.subject,
    size_bytes: upload.size_bytes,
  });
  // Um reenvio usa a mesma reserva. Não sobrescreve outro arquivo.
  if (error && error.code !== "23505") throw error;
  await assertOwner(owner);
}

export async function uploadStudyPdf(owner: string, file: File, upload: PdfUpload) {
  await validateStudyPdf(file);
  if (file.size !== upload.size_bytes) {
    throw new Error("Selecione o mesmo PDF usado para iniciar este envio.");
  }
  await assertOwner(owner);
  const { error } = await supabase.storage.from(BUCKET).upload(filePath(owner, upload.id), file, {
    cacheControl: "0",
    contentType: "application/pdf",
    upsert: false,
  });
  await assertOwner(owner);
  // A requisição pode ter chegado ao Storage mesmo sem uma confirmação no navegador.
  const { data, error: finalizeError } = await supabase.rpc("finalize_study_pdf", {
    p_id: upload.id,
  });
  if (finalizeError || data !== true) {
    if (error && /(?:too large|maximum allowed size|exceeded.*size)/i.test(error.message)) {
      throw new Error("O PDF excede o limite de envio configurado no Caderno.");
    }
    throw new Error("Não foi possível confirmar o envio. Tente novamente com o mesmo PDF.");
  }
  await assertOwner(owner);
}

export async function readStudyPdf(owner: string, pdf: StudyPdf) {
  if (!pdf.ready || pdf.user_id !== owner) throw new Error("Este arquivo não está disponível.");
  await assertOwner(owner);
  const { data, error } = await supabase.storage.from(BUCKET).download(filePath(owner, pdf.id));
  if (error || !data || data.size !== pdf.size_bytes || data.size > STUDY_PDF_LIMIT) {
    throw new Error("Não foi possível abrir este PDF. Tente novamente.");
  }
  await assertOwner(owner);
  return new File([data], `${pdf.title}.pdf`, { type: "application/pdf" });
}

export async function saveStudyPdfPage(owner: string, id: string, page: number) {
  if (!Number.isInteger(page) || page < 1 || page > 100000) return;
  await assertOwner(owner);
  const { data, error } = await supabase
    .from("study_pdfs")
    .update({ last_page: page })
    .eq("user_id", owner)
    .eq("id", id)
    .eq("ready", true)
    .select("id")
    .maybeSingle();
  if (error || !data) throw new Error("Leitura não salva.");
}

export async function deleteStudyPdf(owner: string, pdf: StudyPdf) {
  if (owner !== pdf.user_id) throw new Error("Este arquivo não está disponível.");
  await assertOwner(owner);
  const { error } = await supabase.storage.from(BUCKET).remove([filePath(owner, pdf.id)]);
  if (error) throw new Error("Não foi possível excluir o arquivo. Tente novamente.");
  await assertOwner(owner);
  const reply = await supabase
    .from("study_pdfs")
    .delete()
    .eq("id", pdf.id)
    .eq("user_id", owner)
    .select("id")
    .maybeSingle();
  if (reply.error || !reply.data)
    throw new Error("A exclusão não foi confirmada. Atualize a biblioteca.");
}

export function isStudyPdfNotInstalled(error: unknown) {
  return (
    typeof error === "object" &&
    !!error &&
    "code" in error &&
    (error.code === "PGRST205" || error.code === "42P01")
  );
}
