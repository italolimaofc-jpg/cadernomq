import { supabase } from "@/integrations/supabase/client";

export const REPORT_CATS = ["Gabarito incorreto", "Erro no enunciado/opções", "Imagem com problema", "Questão desatualizada/anulada", "Assunto/área incorretos", "Outro"];

export async function sendReport(question_id: string, category: string, description: string) {
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from("question_reports").insert({ question_id, category, description: description || null, user_email: u.user?.email ?? null });
  if (error) throw error;
}
