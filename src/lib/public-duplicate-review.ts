import { supabase } from "@/integrations/supabase/client";
import { fingerprint } from "@/lib/duplicates";
import { replacementFields, type StoredVersion, type Version } from "@/lib/duplicate-review";

const compareColumns = "id,statement,options,answer,area,subject,instituicao,ano,explanation,images,tags" as const;
export async function getPublicVersions(ids: string[]): Promise<StoredVersion[]> {
  if (!ids.length) return [];
  const all: StoredVersion[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from("public_questions").select(compareColumns).in("id", ids.slice(i, i + 100));
    if (error) throw error;
    for (const row of data ?? []) all.push(row);
  }
  return all;
}
export async function findPublicImportMatches(incoming: Version[]) {
  const wanted = new Set(incoming.map(fingerprint));
  const ids: string[] = [];
  const found = new Set<string>();
  let cursor: string | null = null;
  while (wanted.size && found.size < wanted.size) {
    let query = supabase.from("public_questions").select("id,statement,options,answer").order("id").limit(400);
    if (cursor) query = query.gt("id", cursor);
    const { data, error } = await query;
    if (error) throw error;
    const rows: { id: string; statement: string; options: unknown; answer: string | null }[] = data ?? [];
    for (const row of rows) {
      const key = fingerprint(row);
      if (wanted.has(key) && !found.has(key)) { ids.push(row.id); found.add(key); }
    }
    const last = rows.at(-1)?.id;
    if (!last || last === cursor || rows.length < 400) break;
    cursor = last;
  }
  return getPublicVersions(ids);
}

export async function replacePublicImported(expected: StoredVersion, incoming: Version) {
  const [current] = await getPublicVersions([expected.id]);
  if (!current || fingerprint(current) !== fingerprint(incoming) || fingerprint(current) !== fingerprint(expected)) {
    throw Error("A versão do Banco Público mudou. Abra o arquivo novamente para comparar.");
  }
  const values = replacementFields(current, incoming);
  const { data, error } = await supabase.from("public_questions")
    .update({ ...values, ...(incoming.images?.length ? { image_presentation: {} } : {}) })
    .eq("id", current.id).eq("statement", current.statement)
    .eq("options", JSON.stringify(current.options)).eq("answer", current.answer ?? "").select("id").maybeSingle();
  if (error || data?.id !== current.id) throw Error("Não foi possível confirmar a substituição no Banco Público.");
}
