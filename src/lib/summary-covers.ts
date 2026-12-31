import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import manifest from "./summary-cover-manifest.json";
import gallery from "./summary-cover-gallery.json";
import galleryColors from "./summary-cover-gallery-colors.json";

export type SummaryCover = {
  summary_id: string;
  design: number;
  tone: number;
  image_path: string | null;
  revision: number;
  updated_at: string;
  cover_area?: string | null;
  cover_original?: boolean;
};
export const coverBucket = "summary-covers";
export const coverManifest = manifest;
export function defaultSummaryCover(id: string) {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619) >>> 0;
  return { design: (hash % 10) + 1, tone: ((hash >>> 8) % 10) + 1 };
}
export function coverArt(area: string, design = 1, tone = 1) {
  const d = manifest.designs[Math.min(9, Math.max(0, design - 1))] ?? manifest.designs[0]!;
  const t = manifest.tones[Math.min(9, Math.max(0, tone - 1))] ?? manifest.tones[0]!;
  const names = (manifest.areas as Record<string, string[]>)[area] ?? manifest.fallback;
  const motif =
    (manifest.motifs as Record<string, string>)[names[(Math.max(1, design) - 1) % names.length]!] ??
    manifest.motifs.book;
  return { d, t, motif };
}
export function useSummaryCovers(userId: string | null, ids: string[]) {
  const sorted = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ["summary-covers", userId, sorted],
    enabled: !!userId && sorted.length > 0,
    staleTime: 60000,
    retry: false,
    queryFn: async ({ signal }) => {
      const result: Record<string, SummaryCover> = {};
      for (let i = 0; i < sorted.length; i += 100) {
        const { data, error } = await supabase
          .from("summary_covers")
          .select("*")
          .in("summary_id", sorted.slice(i, i + 100))
          .abortSignal(signal);
        if (error) throw error;
        for (const row of data ?? []) result[row.summary_id] = row;
      }
      return result;
    },
  });
}
export function useSummaryCoverOwners(userId: string | null, ids: string[]) {
  const sorted = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ["summary-cover-owners", userId, sorted],
    enabled: !!userId && sorted.length > 0,
    staleTime: 60000,
    queryFn: async ({ signal }) => {
      const own = new Set<string>();
      for (let i = 0; i < sorted.length; i += 100) {
        const { data, error } = await supabase
          .from("summaries")
          .select("id")
          .eq("user_id", userId!)
          .in("id", sorted.slice(i, i + 100))
          .abortSignal(signal);
        if (error) throw error;
        for (const r of data ?? []) own.add(r.id);
      }
      return own;
    },
  });
}
export function useInvalidateSummaryCovers(userId: string | null) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["summary-covers", userId] });
}
export async function cropCover(file: File, x: number, y: number): Promise<Blob> {
  if (!file.size || file.size > 12 * 1024 * 1024 || !/^image\/(png|jpeg|webp)$/.test(file.type))
    throw Error("Escolha uma imagem PNG, JPEG ou WebP de até 12 MB.");
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  try {
    if (bitmap.width * bitmap.height > 50_000_000) throw Error("Imagem muito grande.");
    canvas.width = 768;
    canvas.height = 480;
    const ratio = 768 / 480,
      sw = Math.min(bitmap.width, bitmap.height * ratio),
      sh = sw / ratio;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Conversor indisponível.");
    ctx.fillStyle = "#21181c";
    ctx.fillRect(0, 0, 768, 480);
    ctx.drawImage(
      bitmap,
      (bitmap.width - sw) * Math.max(0, Math.min(1, x)),
      (bitmap.height - sh) * Math.max(0, Math.min(1, y)),
      sw,
      sh,
      0,
      0,
      768,
      480,
    );
    for (const quality of [0.86, 0.72, 0.56, 0.4]) {
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", quality));
      if (blob?.type === "image/webp" && blob.size <= 307200) return blob;
    }
    throw Error("Não foi possível comprimir a capa em WebP.");
  } finally {
    bitmap.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}
export async function saveSummaryCover(
  userId: string,
  id: string,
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
      uploaded = userId + "/" + id + "/" + crypto.randomUUID() + ".webp";
      const { error } = await supabase.storage.from(coverBucket).upload(uploaded, blob, {
        contentType: "image/webp",
        upsert: false,
        cacheControl: "3600",
      });
      if (error) throw error;
      imagePath = uploaded;
    }
    const { data, error } = await supabase.rpc("summary_cover_save_v2", {
      p_summary_id: id,
      p_expected_revision: current?.revision ?? 0,
      p_design: design,
      p_tone: tone,
      p_image_path: imagePath,
      p_cover_area: coverArea,
      p_cover_original: coverOriginal,
    });
    if (error) throw error;
    if (current?.image_path && current.image_path !== imagePath)
      await supabase.storage.from(coverBucket).remove([current.image_path]);
    return data;
  } catch (e) {
    if (uploaded) await supabase.storage.from(coverBucket).remove([uploaded]);
    throw e;
  }
}

// The artwork collection is independent of the summary's taxonomy. Use stable
// slugs for storage, preserving the original area label in summary records.
const normalizeArea = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
export const coverGalleryAreas = Object.entries(gallery).map(([slug, name]) => ({
  slug,
  name,
}));
export type CoverGalleryArea = (typeof coverGalleryAreas)[number];
const galleryNames = new Map(coverGalleryAreas.map(({ slug, name }) => [slug, name]));
const gallerySlugs = new Map(
  coverGalleryAreas.map(({ slug, name }) => [normalizeArea(name), slug]),
);
export function resolveCoverArea(area: string, selected?: string | null) {
  return selected && galleryNames.has(selected)
    ? selected
    : (gallerySlugs.get(normalizeArea(area)) ?? null);
}
export function coverAreaName(slug: string | null) {
  return slug ? (galleryNames.get(slug) ?? "") : "";
}
export function galleryCoverUrl(area: string, design: number, selected?: string | null) {
  const slug = resolveCoverArea(area, selected);
  if (!slug || !Number.isInteger(design) || design < 1 || design > 10) return null;
  return `/summary-cover-gallery/v1/${slug}/${String(design).padStart(2, "0")}.webp`;
}
export function coverGalleryRows(summaryArea: string, search: string) {
  const first = resolveCoverArea(summaryArea);
  const query = normalizeArea(search);
  const exact = query && coverGalleryAreas.find(({ name }) => normalizeArea(name) === query);
  if (exact) return [exact];
  return coverGalleryAreas
    .filter(({ name }) => normalizeArea(name).includes(query))
    .sort((a, b) =>
      a.slug === first ? -1 : b.slug === first ? 1 : a.name.localeCompare(b.name, "pt-BR"),
    );
}
// Both the web and native clients use a simple, identical 28% solid tint.
// The original artwork and custom uploads are displayed untouched.
export const coverTintOpacity = 0.28;

// Adapt title contrast to the quiet left side of the actual image, including its
// selected translucent tint. No canvas/readback or per-card pixel analysis.
export function galleryTextIsDark(
  area: string,
  design: number,
  selected: string | null | undefined,
  tone: number,
  original: boolean,
) {
  const slug = resolveCoverArea(area, selected);
  const sample = slug && (galleryColors as Record<string, number[][]>)[slug]?.[design - 1];
  if (!sample) return false;
  const color = manifest.tones[tone - 1]?.from ?? manifest.tones[0]!.from;
  const tint = /^#[\da-f]{6}$/i.test(color)
    ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
    : [0, 0, 0];
  const rgb = sample.map(
    (v, i) => (original ? v : v * (1 - coverTintOpacity) + tint[i]! * coverTintOpacity) / 255,
  );
  const linear = rgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722 > 0.23;
}
