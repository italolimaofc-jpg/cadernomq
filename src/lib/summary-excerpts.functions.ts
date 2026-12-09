import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { summaryExcerpt } from "./summary-content";

export const getSummaryExcerpts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ ids: z.array(z.uuid()).min(1).max(25), publicOnly: z.boolean() }))
  .handler(async ({ data, context }) => {
    let query = context.supabase.from("summaries").select("id,content,updated_at").in("id", data.ids);
    if (data.publicOnly) query = query.eq("is_public", true);
    const { data: rows, error } = await query;
    if (error) throw new Error("Não foi possível carregar as prévias dos resumos.");
    return rows.map(({ id, content, updated_at }) => ({ id, excerpt: summaryExcerpt(content), updated_at }));
  });
