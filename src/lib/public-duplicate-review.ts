import { supabase } from "@/integrations/supabase/client";
import { fingerprint, publicImportStatementKey } from "@/lib/duplicates";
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
type Identity = Pick<StoredVersion, "id" | "statement" | "options" | "answer">;
const PAGE = 400;

async function scanMatches(
  wanted: Set<string>,
  read: (after: string | null) => Promise<Identity[]>,
): Promise<Identity[]> {
  if (!wanted.size) return [];
  const found = new Map<string, Identity>();
  let cursor: string | null = null;
  while (found.size < wanted.size) {
    const rows = await read(cursor);
    for (const row of rows) {
      const key = fingerprint(row);
      // Same survivor as the old scan: first exact match by ID.
      if (wanted.has(key) && !found.has(key)) found.set(key, row);
    }
    const last = rows.at(-1)?.id;
    if (!last || last === cursor || rows.length < PAGE) break;
    cursor = last;
  }
  return [...found.values()];
}

async function indexedMatches(incoming: Version[]): Promise<Identity[]> {
  const byPrefix = new Map<string, Set<string>>();
  for (const question of incoming) {
    const prefix = publicImportStatementKey(question.statement);
    const keys = byPrefix.get(prefix) ?? new Set<string>();
    keys.add(fingerprint(question));
    byPrefix.set(prefix, keys);
  }
  const prefixes = [...byPrefix.keys()];
  const matches: Identity[] = [];
  for (let i = 0; i < prefixes.length; i += PAGE) {
    const p_keys = prefixes.slice(i, i + PAGE);
    const wanted = new Set(p_keys.flatMap((prefix) => [...byPrefix.get(prefix)!]));
    const rows = await scanMatches(wanted, async (cursor) => {
      const { data, error } = await supabase.rpc("public_json_import_candidates_v1", {
        p_keys, ...(cursor ? { p_after: cursor } : {}),
      });
      if (error) throw error;
      return data ?? [];
    });
    matches.push(...rows);
  }
  return matches;
}

/** Recheck identities only before inserting, so a retry doesn't reload images/comments. */
export async function findPublicImportIdentities(incoming: Version[]): Promise<Identity[]> {
  try {
    return await indexedMatches(incoming);
  } catch (error) {
    // The old path remains usable if frontend is deployed before the migration.
    // Never treat network, permission, or other DB errors as "no duplicates".
    if ((error as { code?: string } | null)?.code !== "PGRST202") throw error;
    return scanMatches(new Set(incoming.map(fingerprint)), async (cursor) => {
      let query = supabase.from("public_questions").select("id,statement,options,answer").order("id").limit(PAGE);
      if (cursor) query = query.gt("id", cursor);
      const { data, error: scanError } = await query;
      if (scanError) throw scanError;
      return data ?? [];
    });
  }
}

/** Load the full saved versions only for preview/comparison. */
export async function findPublicImportMatches(incoming: Version[]) {
  const matches = await findPublicImportIdentities(incoming);
  return getPublicVersions(matches.map((row) => row.id));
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
