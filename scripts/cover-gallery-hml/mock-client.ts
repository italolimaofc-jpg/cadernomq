// Only used by the dedicated HML Vite config. No network, credentials, or backend.
type Cover = {
  summary_id: string;
  design: number;
  tone: number;
  image_path: string | null;
  revision: number;
  updated_at: string;
  cover_area: string | null;
  cover_original: boolean;
};
type Args = {
  p_summary_id: string;
  p_design: number;
  p_tone: number;
  p_image_path: string | null;
  p_expected_revision: number;
  p_cover_area: string | null;
  p_cover_original: boolean;
};
let rows: Cover[] = [
  {
    summary_id: "30000000-0000-0000-0000-000000000003",
    design: 1,
    tone: 1,
    image_path: null,
    revision: 1,
    updated_at: "2026-12-31T00:00:00Z",
    cover_area: null,
    cover_original: true,
  },
];
export const supabase = {
  from: () => ({
    select: () => ({ in: () => ({ abortSignal: async () => ({ data: rows, error: null }) }) }),
  }),
  rpc: async (_name: string, args: Args) => {
    const next: Cover = {
      summary_id: args.p_summary_id,
      design: args.p_design,
      tone: args.p_tone,
      image_path: args.p_image_path,
      revision: args.p_expected_revision + 1,
      updated_at: new Date().toISOString(),
      cover_area: args.p_cover_area,
      cover_original: args.p_cover_original,
    };
    rows = rows.filter((x) => x.summary_id !== next.summary_id).concat(next);
    return { data: next, error: null };
  },
  storage: {
    from: () => ({
      download: async () => ({ data: null, error: null }),
      remove: async () => ({ data: [], error: null }),
    }),
  },
};
