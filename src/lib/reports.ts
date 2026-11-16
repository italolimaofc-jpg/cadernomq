import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export const REPORT_CATS = ["Gabarito incorreto", "Erro no enunciado/opções", "Imagem com problema", "Questão desatualizada/anulada", "Assunto/área incorretos", "Outro"];

export async function sendReport(question_id: string, category: string, description: string) {
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from("question_reports").insert({ question_id, category, description: description || null, user_email: u.user?.email ?? null });
  if (error) throw error;
}

export function useIsAdmin(userId?: string) {
  const [v, setV] = useState(false);
  useEffect(() => {
    if (!userId) { setV(false); return; }
    void supabase.from("user_roles").select("role").eq("user_id", userId).then(({ data }) => setV(!!data?.some((r) => r.role === "admin")));
  }, [userId]);
  return v;
}
