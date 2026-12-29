type Par = { parent: string; value: string };

/** Never use a service-role key on the public catalogue endpoint. */
function isPublishableKey(key: string): boolean {
  if (key.startsWith("sb_publishable_")) return true;
  try {
    const payload = key.split(".")[1];
    if (!payload) return false;
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))).role === "anon";
  } catch {
    return false;
  }
}

/** Read exclusively the parameterless, explicitly public RPC using the anon key. */
async function readPublicRpc(name: "caderno_public_catalog" | "caderno_public_taxonomy_v2" | "caderno_public_taxonomy_version_v2"): Promise<unknown> {
  const url = process.env["SUPABASE_URL"]?.replace(/\/+$/, "");
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key || !isPublishableKey(key)) throw new Error("Catálogo público indisponível");
  const headers = new Headers({ apikey: key, "Content-Type": "application/json" });
  // New publishable keys are opaque, not JWT bearer tokens.
  if (!key.startsWith("sb_publishable_")) headers.set("Authorization", `Bearer ${key}`);
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers,
    body: "{}",
    signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) throw new Error("Catálogo público indisponível");
  return await response.json();
}

export async function buscarTaxonomiaVersaoV2(): Promise<unknown> {
  return readPublicRpc("caderno_public_taxonomy_version_v2");
}

export async function buscarTaxonomiaPublicaV2(): Promise<unknown> {
  return readPublicRpc("caderno_public_taxonomy_v2");
}

export async function buscarParesPublicos(): Promise<Par[]> {
  const data = await readPublicRpc("caderno_public_catalog");
  if (!Array.isArray(data) || !data.length) throw new Error("Catálogo vazio ou inválido");
  return data.map((row: unknown) => {
    if (!row || typeof row !== "object" || !("parent" in row) || !("value" in row)
      || typeof row.parent !== "string" || typeof row.value !== "string") {
      throw new Error("Catálogo inválido");
    }
    // Defense in depth: ignore any additional columns, even if the RPC changes.
    return { parent: row.parent, value: row.value };
  });
}
