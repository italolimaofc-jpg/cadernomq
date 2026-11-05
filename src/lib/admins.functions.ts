import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { OWNER_EMAIL } from "@/lib/owner";

async function ownerAdmin(claims: { email?: unknown }) {
  if (String(claims.email ?? "").toLowerCase() !== OWNER_EMAIL) throw new Error("Acesso negado");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function allUsers(db: Awaited<ReturnType<typeof ownerAdmin>>) {
  const out: { id: string; email?: string }[] = [];
  for (let page = 1; page < 50; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    out.push(...data.users);
    if (data.users.length < 1000) break;
  }
  return out;
}

export const listAdmins = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = await ownerAdmin(context.claims as { email?: unknown });
    const { data, error } = await db.from("user_roles").select("user_id").eq("role", "admin");
    if (error) throw error;
    const users = await allUsers(db);
    return (data ?? []).map((r) => ({ id: r.user_id, email: users.find((u) => u.id === r.user_id)?.email ?? "(desconhecido)" }));
  });

export const addAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { email: string }) => ({ email: String(i.email).trim().toLowerCase() }))
  .handler(async ({ data, context }) => {
    const db = await ownerAdmin(context.claims as { email?: unknown });
    const user = (await allUsers(db)).find((u) => u.email?.toLowerCase() === data.email);
    if (!user) throw new Error("Nenhuma conta com esse e-mail. A pessoa precisa criar a conta primeiro.");
    const { error } = await db.from("user_roles").upsert({ user_id: user.id, role: "admin" }, { onConflict: "user_id,role" });
    if (error) throw error;
    return { ok: true };
  });

export const removeAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string }) => ({ id: String(i.id) }))
  .handler(async ({ data, context }) => {
    const db = await ownerAdmin(context.claims as { email?: unknown });
    if (data.id === context.userId) throw new Error("Você não pode remover a si mesmo.");
    const { error } = await db.from("user_roles").delete().eq("user_id", data.id).eq("role", "admin");
    if (error) throw error;
    return { ok: true };
  });
