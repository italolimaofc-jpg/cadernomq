import { supabase } from "@/integrations/supabase/client";

const TEN_YEARS = 60 * 60 * 24 * 365 * 10;

/** Uploads an image to the user's folder and returns a long-lived link that also works when shared. */
export function uploadImage(blob: Blob): Promise<string> {
  return uploadImageForOwner(blob);
}

export async function uploadImageForOwner(blob: Blob, expectedOwner?: string): Promise<string> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error("Entre na sua conta para enviar imagens.");
  if (expectedOwner && u.user.id !== expectedOwner) throw new Error("A conta mudou durante a importação.");
  const ext = blob.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
  const path = `${u.user.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("question-images").upload(path, blob, { contentType: blob.type || "image/png" });
  if (error) throw new Error("Não foi possível enviar a imagem.");
  const { data, error: e2 } = await supabase.storage.from("question-images").createSignedUrl(path, TEN_YEARS);
  if (e2 || !data) throw new Error("Não foi possível gerar o link da imagem.");
  return data.signedUrl;
}

/** data: URLs are uploaded; http(s) links are kept as-is. */
export async function resolveImage(src: string): Promise<string> {
  if (!src.startsWith("data:")) return src;
  return uploadImage(await (await fetch(src)).blob());
}
