import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { SummaryCover } from "./summary-covers";
export const studyAreaCoverBucket = "study-area-covers";
export type StudyAreaCover = Omit<SummaryCover, "summary_id"> & {
  user_id: string;
  area_key: string;
};
export function asSummaryCover(cover: StudyAreaCover | undefined): SummaryCover | undefined {
  return cover ? { ...cover, summary_id: cover.area_key } : undefined;
}
export function useStudyAreaCovers(userId: string | null, keys: readonly string[]) {
  const unique = [...new Set(keys)].sort();
  return useQuery({
    queryKey: ["study-area-covers", userId, unique],
    enabled: !!userId && unique.length > 0,
    staleTime: 30_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const result: Record<string, StudyAreaCover> = {};
      for (let i = 0; i < unique.length; i += 100) {
        const { data, error } = await supabase
          .from("study_area_covers")
          .select("*")
          .eq("user_id", userId!)
          .in("area_key", unique.slice(i, i + 100))
          .abortSignal(signal);
        if (error) throw error;
        for (const row of data ?? []) result[row.area_key] = row;
      }
      return result;
    },
  });
}
export function useInvalidateStudyAreaCovers(userId: string | null) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["study-area-covers", userId] });
}
export async function saveStudyAreaCover(
  userId: string,
  key: string,
  current: SummaryCover | undefined,
  design: number,
  tone: number,
  imagePath: string | null,
  blob?: Blob,
  coverArea: string | null = null,
  coverOriginal = true,
) {
  let uploaded: string | undefined;
  try {
    if (blob) {
      uploaded = userId + "/" + key + "/" + crypto.randomUUID() + ".webp";
      const { error } = await supabase.storage
        .from(studyAreaCoverBucket)
        .upload(uploaded, blob, { contentType: "image/webp", upsert: false, cacheControl: "3600" });
      if (error) throw error;
      imagePath = uploaded;
    }
    const { data, error } = await supabase.rpc("study_area_cover_save", {
      p_area_key: key,
      p_expected_revision: current?.revision ?? 0,
      p_design: design,
      p_tone: tone,
      p_image_path: imagePath,
      p_cover_area: coverArea,
      p_cover_original: coverOriginal,
    });
    if (error) throw error;
    if (current?.image_path && current.image_path !== imagePath)
      await supabase.storage.from(studyAreaCoverBucket).remove([current.image_path]);
    return data;
  } catch (e) {
    // RLS protects an object if the save committed but the response was lost.
    if (uploaded) await supabase.storage.from(studyAreaCoverBucket).remove([uploaded]);
    throw e;
  }
}
