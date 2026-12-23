import { supabase } from "@/integrations/supabase/client";
export type GroupKind = "question" | "summary" | "deck" | "kit";
export type ShareKind = GroupKind | "private_question";
export type GroupJoinMode = "approval" | "direct";
export type GroupViewTab = "materials" | "goals" | "ranking";
export type GroupVisibility = "private" | "public";
export type PublicGroup = {
  id: string;
  name: string;
  description: string;
  visibility: "public";
  competition_enabled: boolean;
  members: number;
  cover_path?: string | null;
};
export type Group = {
  id: string;
  name: string;
  description: string;
  role: "owner" | "admin" | "member";
  members: number;
  unread: number;
  active: boolean;
  cover_path?: string | null;
  latest_at?: string | null;
  latest_preview?: string | null;
  latest_sender_id?: string | null;
  latest_author?: string | null;
  join_mode?: GroupJoinMode;
  visibility?: GroupVisibility;
  competition_enabled?: boolean;
};
export type Member = {
  id: string;
  name: string;
  avatar_path?: string | null;
  role: Group["role"];
  active: boolean;
};
export type GroupMessage = {
  seq: number;
  sender_id: string;
  author: string;
  avatar_path?: string | null;
  body: string;
  reply_seq: number | null;
  reply_body: string | null;
  pinned: boolean;
  created_at: string;
  material_id: string | null;
  material_kind: GroupKind | null;
  material_title: string | null;
  material_area: string | null;
  material_subject: string | null;
};
export type GroupMaterial = {
  id: string;
  kind: GroupKind;
  title: string;
  area: string;
  subject: string;
  author: string;
  avatar_path?: string | null;
  allow_import: boolean;
  created_at: string;
};
export type SharedMaterial = {
  id: string;
  kind: GroupKind;
  title: string;
  allow_import: boolean;
  payload: unknown;
};
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const safeId = (x: unknown) => (typeof x === "string" && uuid.test(x) ? x : undefined);
export function parseGroupSearch(s: Record<string, unknown>): {
  group?: string | undefined;
  groupInvite?: string | undefined;
  groupTab?: true | undefined;
  groupView?: GroupViewTab | undefined;
} {
  const group = safeId(s["group"]),
    groupInvite = safeId(s["groupInvite"]);
  return {
    group,
    groupInvite,
    groupTab: group || groupInvite || s["groupTab"] === true ? (true as const) : undefined,
    groupView:
      s["groupView"] === "materials" || s["groupView"] === "goals" || s["groupView"] === "ranking"
        ? s["groupView"]
        : undefined,
  };
}
export async function groupRpc<T>(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const client = supabase as unknown as {
    rpc(
      n: string,
      a: Record<string, unknown>,
    ): PromiseLike<{
      data: T;
      error: { message: string; code?: string } | null;
    }> & {
      abortSignal(s: AbortSignal): PromiseLike<{
        data: T;
        error: { message: string; code?: string } | null;
      }>;
    };
  };
  const request = client.rpc(name, args);
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error)
    throw new Error(
      error.code === "PGRST202"
        ? "Grupos ainda não estão habilitados neste ambiente."
        : error.message,
    );
  return data;
}
export const groupNames: Record<ShareKind, string> = {
  question: "Questão",
  private_question: "Questão",
  summary: "Resumo",
  deck: "Flashcards",
  kit: "Kit de estudo",
};
export const groupKey = (owner: string) => ["study-groups", owner] as const;

const inviteAfterLogin = "caderno:group-invite-after-login";
export function rememberGroupInviteAfterLogin(href = window.location.href) {
  try {
    const url = new URL(href);
    const invite = safeId(url.searchParams.get("groupInvite"));
    if (url.origin === window.location.origin && url.pathname === "/comunidade" && invite)
      window.sessionStorage.setItem(inviteAfterLogin, JSON.stringify({ invite, at: Date.now() }));
  } catch {
    /* optional return */
  }
}
export function takeGroupInviteAfterLogin() {
  try {
    const raw = window.sessionStorage.getItem(inviteAfterLogin);
    window.sessionStorage.removeItem(inviteAfterLogin);
    if (!raw) return undefined;
    const value = JSON.parse(raw);
    return typeof value.at === "number" && Date.now() - value.at < 15 * 60_000
      ? safeId(value.invite)
      : undefined;
  } catch {
    return undefined;
  }
}
