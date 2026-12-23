import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { groupRpc } from "@/lib/study-groups";
import { convertSquarePhoto } from "@/lib/identity-image";

export const GROUP_COVER_BUCKET = "caderno-group-covers";
const coverPath =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/;
export const validGroupCover = (path: unknown): path is string =>
  typeof path === "string" && coverPath.test(path);
export async function getGroupCoverUrls(paths: string[]) {
  if (!paths.length) return {};
  const { data, error } = await supabase.storage
    .from(GROUP_COVER_BUCKET)
    .createSignedUrls(paths, 600);
  if (error) throw error;
  return Object.fromEntries(
    (data ?? [])
      .filter((item) => item.path && item.signedUrl && !item.error)
      .map((item) => [item.path, item.signedUrl]),
  );
}
export async function setGroupCover(group: string, image: File | null) {
  const storage = supabase.storage.from(GROUP_COVER_BUCKET);
  let uploaded: string | null = null;
  try {
    if (image) {
      const blob = await convertSquarePhoto(image, 512);
      uploaded = group + "/" + crypto.randomUUID() + ".jpg";
      const { error } = await storage.upload(uploaded, blob, {
        contentType: "image/jpeg",
        cacheControl: "60",
        upsert: false,
      });
      if (error) throw error;
    }
    const previous = await groupRpc<string | null>("study_group_set_cover", {
      p_group: group,
      p_path: uploaded,
    });
    if (validGroupCover(previous) && previous.startsWith(group + "/") && previous !== uploaded) {
      // The database policy refuses to delete the currently referenced photo.
      // Cleanup errors don't roll back the saved cover.
      await storage.remove([previous]).catch(() => {});
    }
  } catch (error) {
    if (uploaded) await storage.remove([uploaded]).catch(() => {});
    throw error;
  }
}

export function useGroupCovers(owner: string, paths: (string | null | undefined)[]) {
  const valid = [...new Set(paths.filter(validGroupCover))].sort();
  const query = useQuery({
    queryKey: ["study-group-covers", owner, valid],
    queryFn: () => getGroupCoverUrls(valid),
    enabled: valid.length > 0,
    staleTime: 240_000,
    refetchInterval: 300_000,
    retry: false,
  });
  return query.data ?? {};
}
