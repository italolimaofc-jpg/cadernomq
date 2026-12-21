import { supabase } from "@/integrations/supabase/client";
import { readStudyPdf, STUDY_PDF_LIMIT, type StudyPdf } from "@/lib/study-pdfs";

const BUCKET = "caderno-shared-kit-pdfs";
const MISSING = new Set(["PGRST202", "42883"]);
export const KIT_PDF_SHARE_LIMIT = 5;

export type SharedKitPdf = {
  id: string;
  title: string;
  area: string | null;
  subject: string | null;
  size_bytes: number;
  path: string;
};
type StagedKitPdf = Omit<SharedKitPdf, "area" | "subject"> & {
  source_id: string;
  uploaded?: boolean;
};
type KitPdfBundle = { bundle_id: string; files: StagedKitPdf[] };
type Visibility = "link" | "community";

type Rpc = {
  prepare_study_kit_pdfs: {
    args: { p_kit_id: string; p_pdf_ids: string[]; p_request_id: string };
    result: KitPdfBundle;
  };
  share_study_kit_with_pdfs: {
    args: { p_kit_id: string; p_visibility: Visibility; p_bundle_id: string };
    result: string;
  };
  list_shared_kit_pdfs: { args: { p_edition: string }; result: SharedKitPdf[] };
  list_imported_kit_pdfs: { args: { p_kit_id: string }; result: SharedKitPdf[] };
};

export const sharedKitPdfsKey = (owner: string, edition: string) =>
  ["study-kit-shared-pdfs", owner, edition] as const;
export const importedKitPdfsKey = (owner: string, kit: string) =>
  ["study-kit-imported-pdfs", owner, kit] as const;
export const sharedKitPdfTopic = (pdf: SharedKitPdf) => ({
  area: pdf.area ?? "",
  subject: pdf.subject ?? "",
});

async function sameAccount(owner: string) {
  if ((await supabase.auth.getSession()).data.session?.user.id !== owner) {
    throw new Error("A sessão mudou. Abra o kit novamente.");
  }
}

async function kitPdfRpc<K extends keyof Rpc>(
  owner: string,
  name: K,
  args: Rpc[K]["args"],
  options: { optional?: boolean; signal?: AbortSignal | undefined } = {},
): Promise<Rpc[K]["result"] | null> {
  await sameAccount(owner);
  type Call = PromiseLike<{ data: Rpc[K]["result"] | null; error: { code?: string } | null }>;
  const client = supabase as unknown as {
    rpc(name: K, args: Rpc[K]["args"]): Call & { abortSignal(signal: AbortSignal): Call };
  };
  const req = client.rpc(name, args);
  const { data, error } = await (options.signal ? req.abortSignal(options.signal) : req);
  await sameAccount(owner);
  if (error?.code && MISSING.has(error.code) && options.optional) return null;
  if (error)
    throw new Error(
      "Não foi possível confirmar os arquivos do kit. Confira a conexão e tente novamente.",
    );
  return data;
}

export async function listSharedKitPdfs(owner: string, edition: string, signal?: AbortSignal) {
  return (
    (await kitPdfRpc(
      owner,
      "list_shared_kit_pdfs",
      { p_edition: edition },
      {
        optional: true,
        signal,
      },
    )) ?? []
  );
}

export async function listImportedKitPdfs(owner: string, kit: string, signal?: AbortSignal) {
  return (
    (await kitPdfRpc(
      owner,
      "list_imported_kit_pdfs",
      { p_kit_id: kit },
      {
        optional: true,
        signal,
      },
    )) ?? []
  );
}

export async function shareKitWithPdfs(
  owner: string,
  kitId: string,
  visibility: Visibility,
  selected: readonly StudyPdf[],
  requestId: string,
): Promise<string> {
  const ids = [...new Set(selected.map((file) => file.id))].sort();
  if (
    !ids.length ||
    ids.length > KIT_PDF_SHARE_LIMIT ||
    selected.some((file) => !file.ready || file.user_id !== owner)
  ) {
    throw new Error(`Escolha de 1 a ${KIT_PDF_SHARE_LIMIT} PDFs disponíveis do seu kit.`);
  }
  const bundle = await kitPdfRpc(owner, "prepare_study_kit_pdfs", {
    p_kit_id: kitId,
    p_pdf_ids: ids,
    p_request_id: requestId,
  });
  const staged = bundle?.files.map((file) => file.source_id).sort();
  if (!bundle?.bundle_id || !staged || JSON.stringify(staged) !== JSON.stringify(ids)) {
    throw new Error("A seleção de arquivos não pôde ser confirmada. Tente novamente.");
  }

  for (const item of bundle.files) {
    const source = selected.find((pdf) => pdf.id === item.source_id)!;
    if (item.size_bytes !== source.size_bytes || item.size_bytes > STUDY_PDF_LIMIT) {
      throw new Error("O arquivo mudou. Confira a seleção e tente novamente.");
    }
    if (item.uploaded) continue;
    const file = await readStudyPdf(owner, source);
    await sameAccount(owner);
    const { error } = await supabase.storage.from(BUCKET).upload(item.path, file, {
      contentType: "application/pdf",
      cacheControl: "0",
      upsert: false,
    });
    await sameAccount(owner);
    // Um conflito pode significar confirmação de rede perdida. O servidor confere
    // objeto, proprietário e tamanho antes de incluir qualquer arquivo na edição.
    const status = error && "statusCode" in error ? String(error.statusCode) : "";
    if (error && status !== "409")
      throw new Error(
        `Não foi possível enviar “${source.title}”. Tente novamente sem mudar a seleção.`,
      );
  }

  const edition = await kitPdfRpc(owner, "share_study_kit_with_pdfs", {
    p_kit_id: kitId,
    p_visibility: visibility,
    p_bundle_id: bundle.bundle_id,
  });
  if (!edition) throw new Error("A publicação não foi confirmada. Tente novamente.");
  return edition;
}

export async function readSharedKitPdf(owner: string, pdf: SharedKitPdf) {
  await sameAccount(owner);
  const { data, error } = await supabase.storage.from(BUCKET).download(pdf.path);
  if (error || !data || data.size !== pdf.size_bytes || data.size > STUDY_PDF_LIMIT) {
    throw new Error("PDF indisponível. A publicação pode ter sido retirada.");
  }
  await sameAccount(owner);
  return new File([data], pdf.title + ".pdf", { type: "application/pdf" });
}
