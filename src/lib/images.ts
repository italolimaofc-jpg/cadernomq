import { supabase } from "@/integrations/supabase/client";

const ALLOWED = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_SIZE = 10 * 1024 * 1024;
const MEDIA_LINK = /^https:\/\/[a-z0-9.-]+\/api\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Upload raster media to private Storage; persist only a revocable reference. */
export function uploadImage(blob: Blob): Promise<string> {
  return uploadImageForOwner(blob);
}

export async function uploadImageForOwner(blob: Blob, expectedOwner?: string): Promise<string> {
  const mime = blob.type.toLowerCase() === "image/jpg" ? "image/jpeg" : blob.type.toLowerCase();
  if (!blob.size || blob.size > MAX_SIZE || !ALLOWED.has(mime))
    throw new Error("Use uma imagem PNG, JPG, WebP ou GIF de até 10 MB.");
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error("Entre na sua conta para enviar imagens.");
  const owner = u.user.id;
  if (expectedOwner && owner !== expectedOwner) throw new Error("A conta mudou durante a importação.");
  const ext = mime.split("/")[1]!.replace("jpeg", "jpg");
  const path = `${owner}/${crypto.randomUUID()}.${ext}`;
  const bucket = supabase.storage.from("question-images");
  const { error } = await bucket.upload(path, blob, { contentType: mime, cacheControl: "0" });
  if (error) throw new Error("Não foi possível enviar a imagem.");
  try {
    const { data: current } = await supabase.auth.getUser();
    if (current.user?.id !== owner) throw new Error("A conta mudou durante o envio.");
    const { data, error: registerError } = await supabase.rpc("caderno_media_register", { p_path: path });
    if (registerError || typeof data !== "string" || !MEDIA_LINK.test(data))
      throw new Error("Não foi possível registrar a imagem. Confira a conexão ou a versão do servidor.");
    return data;
  } catch (e) {
    // This upload was fresh, uniquely named, and has not been handed to any
    // record. Storage also checks that no live reference exists.
    const { data: current } = await supabase.auth.getUser();
    if (current.user?.id === owner) await bucket.remove([path]).catch(() => {});
    throw e;
  }
}

/** Data URLs are uploaded; existing/external URLs remain untouched. */
export async function resolveImage(src: string): Promise<string> {
  if (!src.startsWith("data:")) return src;
  return uploadImage(await (await fetch(src)).blob());
}
