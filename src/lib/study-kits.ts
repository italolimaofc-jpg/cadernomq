import { supabase } from "@/integrations/supabase/client";
import { AREA_ONLY_SUBJECT, UNLINKED_LABEL, type MaterialLink } from "@/lib/study-material-link";

export type KitKind = "summary" | "deck" | "question";
export type KitItem = MaterialLink & {
  id: string;
  kind: KitKind;
  title: string;
  available: boolean;
};
export type StudyKit = {
  id: string;
  title: string;
  description: string;
  items: KitItem[];
  imported: boolean;
  edition: string | null;
  visibility: "link" | "community" | null;
};
export type SharedKit = {
  id: string;
  title: string;
  description: string;
  author: string;
  avatar_path?: string | null;
  items: KitItem[];
  existing_kit?: string | null;
};
export const KIT_UNLINKED_TOPIC = "unlinked";

export function kitTopicKey({ area, subject }: MaterialLink): string {
  const a = area.trim();
  const s = subject.trim();
  if (a === UNLINKED_LABEL || s === UNLINKED_LABEL || (!a && !s)) return KIT_UNLINKED_TOPIC;
  return JSON.stringify([a, s === AREA_ONLY_SUBJECT ? "" : s]);
}

export function kitTopics(items: readonly KitItem[]) {
  const topics = new Map<string, { key: string; name: string; area: string }>();
  for (const item of items) {
    const key = kitTopicKey(item);
    if (topics.has(key)) continue;
    const area = item.area.trim();
    const subject = item.subject.trim();
    const name =
      key === KIT_UNLINKED_TOPIC
        ? UNLINKED_LABEL
        : subject && subject !== AREA_ONLY_SUBJECT
          ? subject
          : area + " (sem assunto)";
    topics.set(key, { key, name, area });
  }
  const values = [...topics.values()];
  const counts = new Map<string, number>();
  for (const { name } of values) counts.set(name, (counts.get(name) ?? 0) + 1);
  return values
    .sort((a, b) => {
      if (a.key === KIT_UNLINKED_TOPIC) return 1;
      if (b.key === KIT_UNLINKED_TOPIC) return -1;
      return a.name.localeCompare(b.name, "pt-BR") || a.area.localeCompare(b.area, "pt-BR");
    })
    .map(({ key, name, area }) => ({
      key,
      label: (counts.get(name) ?? 0) > 1 && area ? name + " · " + area : name,
    }));
}

export const KIT_PAGE = 24;
export const kitNames: Record<KitKind, string> = {
  summary: "Resumo",
  deck: "Baralho",
  question: "Questão",
};
export const kitItemKey = (item: Pick<KitItem, "kind" | "id">) => item.kind + ":" + item.id;
export const kitQuery = (userId: string) => ["study-kits", userId] as const;

export function parseKitSearch(input: Record<string, unknown>): { kit?: string; kitTab?: boolean } {
  const kit =
    typeof input["kit"] === "string" &&
    /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input["kit"])
      ? input["kit"]
      : undefined;
  return kit ? { kit, kitTab: true } : input["kitTab"] === true ? { kitTab: true } : {};
}

export function kitCounts(items: readonly KitItem[]) {
  const counts = { summary: 0, deck: 0, question: 0 };
  for (const item of items) counts[item.kind]++;
  const label = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return [
    label(counts.summary, "resumo", "resumos"),
    label(counts.deck, "baralho", "baralhos"),
    label(counts.question, "questão", "questões"),
  ].join(" · ");
}

// Isolate the new RPC contract until schema types are generated from the deployed migration.
type KitRpc = {
  study_kits_list: { args: Record<string, never>; result: StudyKit[] };
  study_kit_find: { args: { p_kind: KitKind; p_search: string }; result: KitItem[] };
  study_kit_save: {
    args: {
      p_id: string;
      p_title: string;
      p_description: string;
      p_items: { id: string; kind: KitKind }[];
    };
    result: string;
  };
  study_kit_withdraw: { args: { p_id: string; p_remove: boolean }; result: null };
  study_kit_share: { args: { p_id: string; p_visibility: "link" | "community" }; result: string };
  study_kit_share_with_images: {
    args: { p_id: string; p_visibility: "link" | "community"; p_images: Record<string, string> };
    result: string;
  };
  study_kit_discover: {
    args: { p_query: string; p_area: string; p_offset: number };
    result: SharedKit[];
  };
  study_kit_preview: { args: { p_edition: string }; result: SharedKit | null };
  study_kit_import: {
    args: {
      p_edition: string;
      p_request: string;
      p_links: Record<string, MaterialLink>;
      p_copy_kit: boolean;
      p_copy_items: boolean;
    };
    result: { id: string; skipped: number };
  };
};
export async function kitRpc<K extends keyof KitRpc>(
  name: K,
  args: KitRpc[K]["args"],
  signal?: AbortSignal,
): Promise<KitRpc[K]["result"]> {
  type Response = { data: KitRpc[K]["result"]; error: { message: string; code?: string } | null };
  const client = supabase as unknown as {
    rpc(
      name: K,
      args: KitRpc[K]["args"],
    ): PromiseLike<Response> & { abortSignal(signal: AbortSignal): PromiseLike<Response> };
  };
  const request = client.rpc(name, args);
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error) {
    if (["PGRST202", "42883"].includes(error.code ?? ""))
      throw new Error("Kits de estudo ainda não estão habilitados neste ambiente.");
    throw new Error(error.message);
  }
  return data;
}

const kitAfterLoginKey = "caderno:kit-de-estudo:depois-do-login";

/** Keep the existing OAuth redirect origin; defer just the validated kit ID in this tab. */
export function rememberKitAfterLogin(href = window.location.href) {
  try {
    const url = new URL(href);
    const { kit } = parseKitSearch({ kit: url.searchParams.get("kit") });
    if (url.origin === window.location.origin && url.pathname === "/comunidade" && kit) {
      window.sessionStorage.setItem(kitAfterLoginKey, JSON.stringify({ kit, at: Date.now() }));
    }
  } catch {
    // Login still works when session storage is blocked.
  }
}

export function takeKitAfterLogin(now = Date.now()): string | undefined {
  try {
    const raw = window.sessionStorage.getItem(kitAfterLoginKey);
    if (!raw) return undefined;
    window.sessionStorage.removeItem(kitAfterLoginKey);
    const saved = JSON.parse(raw) as { kit?: unknown; at?: unknown } | null;
    if (typeof saved?.at !== "number" || saved.at > now || now - saved.at > 20 * 60_000)
      return undefined;
    return parseKitSearch({ kit: saved.kit }).kit;
  } catch {
    return undefined;
  }
}
