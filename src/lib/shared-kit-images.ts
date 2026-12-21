import { supabase } from "@/integrations/supabase/client";
import { isSharedKitWebp } from "@/lib/shared-kit-image-format";
import { kitRpc, type StudyKit } from "@/lib/study-kits";

const maxSize = 10 * 1024 * 1024;
const bucket = "question-images";

export function ownedKitImagePath(value: string, owner: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const path =
      /^\/storage\/v1\/object\/(?:sign|authenticated)\/question-images\/([a-z0-9_.-]+\/[a-z0-9_.-]+)$/i.exec(
        url.pathname,
      )?.[1];
    // Never fetch the URL or use its query. Read only from the configured Storage,
    // whose own policy also requires the active account's folder.
    return path?.startsWith(owner + "/") && !path.endsWith("/.") && !path.endsWith("/..")
      ? path
      : null;
  } catch {
    return null;
  }
}

async function webpCopy(file: Blob, budget: number): Promise<string> {
  if (!file.size || file.size > maxSize || !/^image\/(?:png|jpeg|webp)$/i.test(file.type))
    throw new Error("O arquivo não é uma imagem PNG, JPEG ou WebP válida.");
  const image = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("O navegador não disponibilizou o conversor.");
    const longEdge = Math.max(image.width, image.height);
    for (const edge of [1800, 1440, 1120, 860, 720]) {
      const scale = Math.min(1, edge / longEdge);
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.88, 0.77, 0.65, 0.55]) {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/webp", quality),
        );
        if (!blob || blob.type !== "image/webp")
          throw new Error("O navegador não gerou a cópia WebP.");
        if (blob.size > budget) continue;
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ""));
          reader.onerror = () => reject(new Error("Não foi possível ler a cópia da imagem."));
          reader.readAsDataURL(blob);
        });
        if (isSharedKitWebp(data)) return data;
      }
    }
    throw new Error("A imagem não cabe no tamanho da edição sem reduzir demais sua resolução.");
  } finally {
    image.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function prepareStudyKitImages(
  kit: Pick<StudyKit, "items">,
  owner: string,
  onProgress: (value: { done: number; total: number }) => void,
) {
  const summaryIds = kit.items
    .filter((item) => item.kind === "summary" && item.available)
    .map((item) => item.id);
  if (!summaryIds.length) return null;

  const { data: rows, error } = await supabase
    .from("summaries")
    .select("id,title,content")
    .eq("user_id", owner)
    .in("id", summaryIds);
  if (error) throw new Error("Não foi possível preparar os resumos do kit. Tente novamente.");
  const paths = new Map<string, string>();
  let inline = false;
  for (const summary of rows ?? []) {
    // A template is inert: none of the original URLs are loaded by the parser.
    const template = document.createElement("template");
    template.innerHTML = summary.content;
    for (const img of template.content.querySelectorAll("img[src]")) {
      const src = img.getAttribute("src") ?? "";
      if (isSharedKitWebp(src)) inline = true;
      const path = ownedKitImagePath(src, owner);
      if (path) paths.set(path, summary.title);
    }
  }
  if (!paths.size && !inline) return null;
  if (paths.size > 250)
    throw new Error("Divida este kit: a publicação suporta até 250 imagens privadas por edição.");

  const list = [...paths];
  const images: Record<string, string> = {};
  const budget = Math.min(180 * 1024, Math.floor((16 * 1024 * 1024) / Math.max(1, list.length)));
  let next = 0,
    done = 0;
  let failure: Error | undefined;
  if (list.length) onProgress({ done, total: list.length });
  await Promise.all(
    Array.from({ length: Math.min(3, list.length) }, async () => {
      while (next < list.length && !failure) {
        const [path, title] = list[next++]!;
        try {
          const { data, error: downloadError } = await supabase.storage.from(bucket).download(path);
          if (downloadError || !data)
            throw new Error("O original não está mais disponível no acervo.");
          images[path] = await webpCopy(data, budget);
          onProgress({ done: ++done, total: list.length });
        } catch (e) {
          failure ??= new Error(
            "Não foi possível copiar uma imagem de “" +
              title +
              "”. " +
              (e instanceof Error ? e.message : "Tente novamente."),
          );
        }
      }
    }),
  );
  if (failure) throw failure;
  return images;
}
export async function shareStudyKit(
  kit: StudyKit,
  owner: string,
  visibility: "link" | "community",
  onProgress: (value: { done: number; total: number }) => void,
) {
  const images = await prepareStudyKitImages(kit, owner, onProgress);
  return images === null
    ? kitRpc("study_kit_share", { p_id: kit.id, p_visibility: visibility })
    : kitRpc("study_kit_share_with_images", {
        p_id: kit.id,
        p_visibility: visibility,
        p_images: images,
      });
}
